import { AppConfig } from '../config/env.js'
import { PasswordService } from '../features/auth/PasswordService.js'
import { Database } from '../infrastructure/database.js'
import { createLogger } from '../infrastructure/logger.js'
import { DemoSeeder } from './DemoSeeder.js'

const config = AppConfig.load()
const logger = createLogger(config.isProduction)
const db = new Database(config.env.DATABASE_URL)
try {
  await new DemoSeeder(db, new PasswordService(), logger).seed(config.env)
  logger.info('Seed completed')
} finally {
  await db.disconnect()
}
