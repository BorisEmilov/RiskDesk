import { pino, type Logger } from 'pino'

export type { Logger }

export function createLogger(production: boolean): Logger {
  return pino({
    level: process.env.LOG_LEVEL ?? 'info',
    redact: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie'],
    ...(production
      ? {}
      : { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } } }),
  })
}
