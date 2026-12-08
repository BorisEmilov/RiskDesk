export abstract class AppError extends Error {
  abstract readonly status: number
  abstract readonly title: string
}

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

export class ValidationError extends AppError {
  override readonly status = 400
  override readonly title = 'Invalid data'
  constructor(readonly errors: Record<string, string[]>) {
    super('Check the highlighted fields.')
  }
}
