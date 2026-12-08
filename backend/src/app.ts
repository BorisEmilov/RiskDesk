import cookieParser from 'cookie-parser'
import cors from 'cors'
import express, { type Express } from 'express'
import helmet from 'helmet'
import { pinoHttp } from 'pino-http'
import type { Container } from './container.js'

export function createApp(c: Container): Express {
  const app = express()
  const { controllers: ctl, authMiddleware: auth } = c

  // Behind a reverse proxy: needed for per-IP rate limiting
  app.set('trust proxy', 1)
  app.disable('x-powered-by')
  app.use(helmet())
  app.use(cors({ origin: c.config.env.CORS_ORIGIN, credentials: true }))
  app.use(cookieParser())
  app.use(express.json({ limit: '256kb' }))
  app.use(pinoHttp({ logger: c.logger, autoLogging: { ignore: (req) => req.url === '/health' } }))

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok' })
  })

  app.use('/api/auth', ctl.auth.router())

  app.use('/api/v1', auth.requireApiKey, ctl.ingestion.router())

  app.use('/api/alerts', auth.requireUser, ctl.alerts.router())
  app.use('/api/audit', auth.requireUser, ctl.audit.router())

  app.use(c.errorHandler.notFound)
  app.use(c.errorHandler.handle)
  return app
}
