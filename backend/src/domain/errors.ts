// What it is: errors with an HTTP meaning. Services throw them and ErrorHandler turns them
// into application/problem+json responses (RFC 9457) with the right status code.

export abstract class AppError extends Error {
  abstract readonly status: number
  abstract readonly title: string
}

/** Violation of a business rule (closing without justification, reactivating a self-excluded player...). */
export class DomainError extends AppError {
  override readonly status = 422
  override readonly title = 'Business rule violated'
}

export class NotFoundError extends AppError {
  override readonly status = 404
  override readonly title = 'Resource not found'
}

export class ConflictError extends AppError {
  override readonly status = 409
  override readonly title = 'Conflict'
}

export class ForbiddenError extends AppError {
  override readonly status = 403
  override readonly title = 'Action not allowed'
}

export class UnauthorizedError extends AppError {
  override readonly status = 401
  override readonly title = 'Not authenticated'
}

/** Invalid input data: errors groups the messages by field ("profile.email": [...]). */
export class ValidationError extends AppError {
  override readonly status = 400
  override readonly title = 'Invalid data'
  constructor(readonly errors: Record<string, string[]>) {
    super('Check the highlighted fields.')
  }
}
