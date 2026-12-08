import { createServer } from 'node:http'
import { createApp } from './app.js'
import { AppConfig } from './config/env.js'
import { Container } from './container.js'
import { createLogger } from './infrastructure/logger.js'
import { RealtimeGateway } from './realtime/RealtimeGateway.js'
import { SocketIoNotifier } from './realtime/RealtimeNotifier.js'

const config = AppConfig.load()
const logger = createLogger(config.isProduction)
const container = new Container(config, logger)

if (config.env.SEED_DEMO) await container.seeder.seed(config.env)

const httpServer = createServer(createApp(container))
const gateway = new RealtimeGateway(
  httpServer,
  container.tokens,
  container.redis,
  config.env.CORS_ORIGIN,
  logger,
)
container.notifier.use(new SocketIoNotifier(gateway.io, logger))

const workers = config.env.RUN_WORKERS ? container.createWorkers() : null
workers?.start()

httpServer.listen(config.env.PORT, () => {
  logger.info(`RiskDesk API at http://localhost:${config.env.PORT}`)
})

let stopping = false
async function shutdown(signal: string) {
  if (stopping) return
  stopping = true
  logger.info({ signal }, 'Shutting down...')
  httpServer.close()
  await workers?.stop()
  await gateway.close()
  await container.dispose()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown('SIGINT'))
process.on('SIGTERM', () => void shutdown('SIGTERM'))
