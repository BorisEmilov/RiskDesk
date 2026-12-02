// What it is: the identity of the caller (dashboard user or casino with an API key) and the "actor"
// that signs each audit entry.
// Connection: AuthMiddleware fills req.user / req.operatorId; controllers read them with
// currentUser() and currentOperatorId(); services receive an Actor for auditing.
import type { Request } from 'express'
import type { UserRole } from '../domain/enums.js'
import { UnauthorizedError } from '../domain/errors.js'

export interface AuthUser {
  id: string
  operatorId: string
  name: string
  email: string
  role: UserRole
}

// We extend Express's Request type with what the authentication middleware adds
declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser
      operatorId?: string
    }
  }
}

/** Author of a change for the audit log: a user or the system. */
export class Actor {
  constructor(
    readonly userId: string | null,
    readonly name: string,
  ) {}

  static readonly system = new Actor(null, 'System')

  static from(user: AuthUser) {
    return new Actor(user.id, user.name)
  }
}

export function currentUser(req: Request): AuthUser {
  if (!req.user) throw new UnauthorizedError('Invalid session.')
  return req.user
}

export function currentOperatorId(req: Request): string {
  if (!req.operatorId) throw new UnauthorizedError('Missing operator.')
  return req.operatorId
}

export const isAdmin = (user: AuthUser) => user.role === 'Admin'
