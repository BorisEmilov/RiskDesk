// What it is: issuing and validating the dashboard JWTs and generating refresh tokens.
// Connection: AuthService issues tokens; AuthMiddleware and RealtimeGateway validate them.
// The JWT carries: sub (user), op (operator), name, email and role.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { z } from 'zod'
import type { AuthUser } from '../../common/identity.js'
import { USER_ROLES } from '../../domain/enums.js'
import { UnauthorizedError } from '../../domain/errors.js'

export interface TokenOptions {
  issuer: string
  audience: string
  signingKey: string
  accessTokenMinutes: number
}

const ClaimsSchema = z.object({
  sub: z.string(),
  op: z.string(),
  name: z.string(),
  email: z.string(),
  role: z.enum(USER_ROLES),
})

export class TokenService {
  constructor(private readonly options: TokenOptions) {}

  createAccessToken(user: AuthUser): { token: string; expiresAt: Date } {
    const expiresAt = new Date(Date.now() + this.options.accessTokenMinutes * 60_000)
    const token = jwt.sign(
      { op: user.operatorId, name: user.name, email: user.email, role: user.role },
      this.options.signingKey,
      {
        algorithm: 'HS256',
        subject: user.id,
        issuer: this.options.issuer,
        audience: this.options.audience,
        expiresIn: this.options.accessTokenMinutes * 60,
        jwtid: randomUUID(),
      },
    )
    return { token, expiresAt }
  }

  /** Validates signature, issuer, audience and expiry. Returns the identity or throws 401. */
  verifyAccessToken(token: string): AuthUser {
    let payload: unknown
    try {
      payload = jwt.verify(token, this.options.signingKey, {
        algorithms: ['HS256'], // pinning the algorithm prevents "alg: none" or algorithm confusion attacks
        issuer: this.options.issuer,
        audience: this.options.audience,
        clockTolerance: 30,
      })
    } catch {
      throw new UnauthorizedError('Invalid or expired token.')
    }
    const claims = ClaimsSchema.safeParse(payload)
    if (!claims.success) throw new UnauthorizedError('Token is missing the expected data.')
    const c = claims.data
    return { id: c.sub, operatorId: c.op, name: c.name, email: c.email, role: c.role }
  }

  generateRefreshToken(): string {
    return randomBytes(64).toString('base64url')
  }

  /** We only store the hash in the database: if the table leaks, the tokens are useless. */
  hashToken(token: string): string {
    return createHash('sha256').update(token, 'utf8').digest('hex')
  }
}
