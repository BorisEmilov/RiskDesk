// What it is: operator registration, login, refresh with rotation (and reuse detection) and logout.
// Connection: AuthController. On registration it creates in ONE transaction: operator + API key +
// Admin user + the default configuration of every detector.
import { z } from 'zod'
import type { AuthUser } from '../../common/identity.js'
import { emailField } from '../../common/validation.js'
import { DetectorCatalog } from '../../detection/DetectorCatalog.js'
import type { UserRole } from '../../domain/enums.js'
import { ConflictError } from '../../domain/errors.js'
import { type Database, isUniqueViolation, type Tx } from '../../infrastructure/database.js'
import type { Logger } from '../../infrastructure/logger.js'
import { ApiKeyService } from '../apikeys/ApiKeyService.js'
import type { PasswordService } from './PasswordService.js'
import type { TokenService } from './TokenService.js'

export const RegisterSchema = z.object({
  operatorName: z.string().trim().min(2).max(100),
  name: z.string().trim().min(2).max(100),
  email: emailField,
  password: z.string().min(8, 'The password must be at least 8 characters long').max(100),
})
export type RegisterInput = z.infer<typeof RegisterSchema>

export const LoginSchema = z.object({
  email: z.string().trim().toLowerCase().min(3).max(256),
  password: z.string().min(1).max(100),
})

export interface UserDto {
  id: string
  name: string
  email: string
  role: UserRole
  operatorName: string
}

export interface AuthResponse {
  accessToken: string
  expiresAt: string
  user: UserDto
}

/** What the service returns: the JSON response + the refresh token, which goes in a cookie. */
export interface AuthResult {
  response: AuthResponse
  refreshToken: string
  refreshExpiresAt: Date
}

interface UserWithOperator {
  id: string
  operatorId: string
  name: string
  email: string
  role: UserRole
  operator: { name: string }
}

export class AuthService {
  // Grace period for near-simultaneous refreshes (two tabs): that's not theft
  private static readonly REUSE_GRACE_MS = 30_000

  constructor(
    private readonly db: Database,
    private readonly tokens: TokenService,
    private readonly passwords: PasswordService,
    private readonly refreshTokenDays: number,
    private readonly logger: Logger,
  ) {}

  /** Creates the casino, its first Admin and an API key that is returned only ONCE. */
  async register(input: RegisterInput): Promise<AuthResult & { apiKey: string }> {
    const passwordHash = await this.passwords.hash(input.password)
    const apiKey = ApiKeyService.generate()
    try {
      return await this.db.inTransaction(async (tx) => {
        const operator = await tx.operator.create({
          data: {
            name: input.operatorName,
            apiKeyHash: ApiKeyService.hash(apiKey),
            apiKeyPrefix: ApiKeyService.prefix(apiKey),
          },
        })
        const user = await tx.user.create({
          data: {
            operatorId: operator.id,
            email: input.email,
            name: input.name,
            role: 'Admin',
            passwordHash,
          },
          include: { operator: { select: { name: true } } },
        })
        await tx.detectorSetting.createMany({ data: DetectorCatalog.defaultSettings(operator.id) })
        const result = await this.issue(tx, user)
        return { ...result, apiKey }
      })
    } catch (err) {
      if (isUniqueViolation(err)) throw new ConflictError('An account with that email already exists.')
      throw err
    }
  }

  async login(email: string, password: string): Promise<AuthResult | null> {
    const user = await this.db.client.user.findUnique({
      where: { email: email.trim().toLowerCase() },
      include: { operator: { select: { name: true } } },
    })
    const valid = await this.passwords.verify(password, user?.passwordHash)
    if (!user || !valid || !user.isActive) return null
    return this.db.inTransaction((tx) => this.issue(tx, user))
  }

  async refresh(token: string): Promise<AuthResult | null> {
    const hash = this.tokens.hashToken(token)
    const stored = await this.db.client.refreshToken.findUnique({
      where: { tokenHash: hash },
      include: { user: { include: { operator: { select: { name: true } } } } },
    })
    if (!stored) return null

    if (stored.revokedAt) {
      // Reuse of an already rotated token outside the grace period: possible theft.
      // We close ALL of the user's sessions.
      if (Date.now() - stored.revokedAt.getTime() > AuthService.REUSE_GRACE_MS) {
        this.logger.warn(
          { userId: stored.userId },
          'Refresh token reuse: revoking all sessions',
        )
        await this.revokeAll(stored.userId)
      }
      return null
    }
    if (stored.expiresAt.getTime() <= Date.now() || !stored.user.isActive) return null

    return this.db.inTransaction(async (tx) => {
      // Conditional revocation: if two requests refresh at once with the same token,
      // only one succeeds (the other sees count = 0). So there are never two valid successors.
      const revoked = await tx.refreshToken.updateMany({
        where: { id: stored.id, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      if (revoked.count === 0) return null
      const result = await this.issue(tx, stored.user)
      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { replacedByTokenHash: this.tokens.hashToken(result.refreshToken) },
      })
      return result
    })
  }

  async logout(token: string) {
    await this.db.client.refreshToken.updateMany({
      where: { tokenHash: this.tokens.hashToken(token), revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }

  async revokeAll(userId: string) {
    await this.db.client.refreshToken.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() },
    })
  }

  private async issue(tx: Tx, user: UserWithOperator): Promise<AuthResult> {
    const identity: AuthUser = {
      id: user.id,
      operatorId: user.operatorId,
      name: user.name,
      email: user.email,
      role: user.role,
    }
    const access = this.tokens.createAccessToken(identity)
    const refreshToken = this.tokens.generateRefreshToken()
    const refreshHash = this.tokens.hashToken(refreshToken)
    const refreshExpiresAt = new Date(Date.now() + this.refreshTokenDays * 24 * 60 * 60 * 1000)
    await tx.refreshToken.create({
      data: { userId: user.id, tokenHash: refreshHash, expiresAt: refreshExpiresAt },
    })

    return {
      response: {
        accessToken: access.token,
        expiresAt: access.expiresAt.toISOString(),
        user: {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          operatorName: user.operator.name,
        },
      },
      refreshToken,
      refreshExpiresAt,
    }
  }
}
