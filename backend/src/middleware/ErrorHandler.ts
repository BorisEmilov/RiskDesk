// What it is: the global error handler. Turns any exception into an
// application/problem+json response (RFC 9457) with the correct HTTP code and never leaks internal details.
// Connection: app.ts registers it last. Express 5 also forwards errors from async
// handlers here (no need to wrap them in try/catch or in "asyncHandler" anymore).
import type { NextFunction, Request, Response } from 'express'
import { Prisma } from '@prisma/client'
import { AppError, ValidationError } from '../domain/errors.js'
import type { Logger } from '../infrastructure/logger.js'

interface Problem {
  status: number
  title: string
  detail?: string
  errors?: Record<string, string[]>
}

export class ErrorHandler {
  constructor(private readonly logger: Logger) {}

  notFound = (req: Request, res: Response) => {
    this.send(res, { status: 404, title: 'Route not found', detail: `${req.method} ${req.path}` })
  }

  // Express identifies the error middleware because it has FOUR parameters
  handle = (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    this.send(res, this.toProblem(err, req))
  }

  private toProblem(err: unknown, req: Request): Problem {
    if (err instanceof ValidationError)
      return { status: 400, title: err.title, detail: err.message, errors: err.errors }
    if (err instanceof AppError) return { status: err.status, title: err.title, detail: err.message }

    if (err instanceof Prisma.PrismaClientKnownRequestError) {
      if (err.code === 'P2002')
        return { status: 409, title: 'Conflict', detail: 'A record with that data already exists.' }
      if (err.code === 'P2025')
        return { status: 404, title: 'Resource not found', detail: 'The record does not exist.' }
    }

    // Malformed JSON or body too large (thrown by express.json())
    const httpErr = err as { type?: string; status?: number }
    if (httpErr?.type === 'entity.parse.failed')
      return { status: 400, title: 'Invalid JSON', detail: 'The body is not valid JSON.' }
    if (httpErr?.type === 'entity.too.large') return { status: 413, title: 'Cuerpo demasiado grande' }

    this.logger.error({ err, path: req.path }, 'Unhandled error')
    return { status: 500, title: 'Internal server error' }
  }

  private send(res: Response, problem: Problem) {
    if (res.headersSent) return
    res.status(problem.status).type('application/problem+json').json(problem)
  }
}
