// What it is: the structured logger (pino). In development it is readable with pino-pretty; in
// production it writes JSON, which is what Loki, CloudWatch, Datadog... expect.
// Connection: container.ts creates it and passes it to the services that log activity.
import { pino, type Logger } from 'pino'

export type { Logger }

export function createLogger(production: boolean): Logger {
  return pino({
    level: process.env.LOG_LEVEL ?? 'info',
    // Never write secrets to the logs
    redact: ['req.headers.authorization', 'req.headers["x-api-key"]', 'req.headers.cookie'],
    ...(production
      ? {}
      : { transport: { target: 'pino-pretty', options: { singleLine: true, translateTime: 'HH:MM:ss' } } }),
  })
}
