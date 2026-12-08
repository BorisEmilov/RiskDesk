import { Emitter } from '@socket.io/redis-emitter'
import { AppConfig } from './config/env.js'
import { Container } from './container.js'
import { createLogger } from './infrastructure/logger.js'
import { RedisEmitterNotifier } from './realtime/RealtimeNotifier.js'

const config = AppConfig.load()
const logger = createLogger(config.isProduction)
const container = new Container(config, logger)

container.notifier.use(new RedisEmitterNotifier(new Emitter(container.redis.create()), logger))
const workers = container.createWorkers()
workers.start()
logger.info('RiskDesk worker running')

async function shutdown() {
  await workers.stop()
  await container.dispose()
  process.exit(0)
}
process.on('SIGINT', () => void shutdown())
process.on('SIGTERM', () => void shutdown())
