// What it is: the authentication and authorization middlewares.
// - requireUser: dashboard JWT in "Authorization: Bearer ...".
// - requireRole('Admin'): additionally requires a role.
// - requireApiKey: X-Api-Key header from the casino's backend.
// Connection: app.ts and each controller's routers apply them to their routes.
import type { NextFunction, Request, RequestHandler, Response } from 'express'
import type { UserRole } from '../domain/enums.js'
import { ForbiddenError, UnauthorizedError } from '../domain/errors.js'
import type { ApiKeyService } from '../features/apikeys/ApiKeyService.js'
import type { TokenService } from '../features/auth/TokenService.js'

export const API_KEY_HEADER = 'x-api-key'

export class AuthMiddleware {
  constructor(
    private readonly tokens: TokenService,
    private readonly apiKeys: ApiKeyService,
  ) {}

  requireUser: RequestHandler = (req: Request, _res: Response, next: NextFunction) => {
    const header = req.headers.authorization
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedError('Missing access token.')
    const user = this.tokens.verifyAccessToken(header.slice('Bearer '.length).trim())
    req.user = user
    req.operatorId = user.operatorId
    next()
  }

  requireRole(role: UserRole): RequestHandler {
    return (req, _res, next) => {
      if (!req.user) throw new UnauthorizedError('Invalid session.')
      if (req.user.role !== role) throw new ForbiddenError('Your role does not allow this action.')
      next()
    }
  }

  requireApiKey: RequestHandler = async (req: Request, _res: Response, next: NextFunction) => {
    const key = req.header(API_KEY_HEADER)
    if (!key) throw new UnauthorizedError('Missing X-Api-Key header.')
    const operatorId = await this.apiKeys.resolve(key)
    if (!operatorId) throw new UnauthorizedError('Invalid API key.')
    req.operatorId = operatorId
    next()
  }
}
