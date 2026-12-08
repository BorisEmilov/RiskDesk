import type { AppConfig } from './config/env.js'
import { DemoSeeder } from './db/DemoSeeder.js'
import { DetectionEngine } from './detection/DetectionEngine.js'
import { RULE_DETECTORS } from './detection/Detectors.js'
import { DetectorSettingsProvider } from './detection/DetectorSettingsProvider.js'
import { AlertService } from './features/alerts/AlertService.js'
import { AlertsController } from './features/alerts/AlertsController.js'
import { CooldownService } from './features/alerts/CooldownService.js'
import { ApiKeyService } from './features/apikeys/ApiKeyService.js'
import { AuditController } from './features/audit/AuditController.js'
import { AuditService } from './features/audit/AuditService.js'
import { AuthController } from './features/auth/AuthController.js'
import { AuthService } from './features/auth/AuthService.js'
import { PasswordService } from './features/auth/PasswordService.js'
import { TokenService } from './features/auth/TokenService.js'
import { EventProcessor } from './features/ingestion/EventProcessor.js'
import { EventQueue } from './features/ingestion/EventQueue.js'
import { IngestionController } from './features/ingestion/IngestionController.js'
import { IngestionService } from './features/ingestion/IngestionService.js'
import { Database } from './infrastructure/database.js'
import type { Logger } from './infrastructure/logger.js'
import { RedisConnections } from './infrastructure/redis.js'
import { AuthMiddleware } from './middleware/AuthMiddleware.js'
import { ErrorHandler } from './middleware/ErrorHandler.js'
import { DelegatingNotifier } from './realtime/RealtimeNotifier.js'

export class Container {
  readonly db: Database
  readonly redis: RedisConnections
  readonly notifier = new DelegatingNotifier()
  private readonly queueConnection

  readonly tokens: TokenService
  readonly passwords = new PasswordService()
  readonly apiKeys: ApiKeyService
  readonly authService: AuthService
  readonly audit: AuditService
  readonly settings: DetectorSettingsProvider
  readonly eventQueue: EventQueue
  readonly alerts: AlertService
  readonly ingestion: IngestionService
  readonly engine: DetectionEngine
  readonly seeder: DemoSeeder

  readonly authMiddleware: AuthMiddleware
  readonly errorHandler: ErrorHandler
  readonly controllers

  constructor(
    readonly config: AppConfig,
    readonly logger: Logger,
  ) {
    const env = config.env
    this.db = new Database(env.DATABASE_URL)
    this.redis = new RedisConnections(env.REDIS_URL, logger)
    this.queueConnection = this.redis.create()

    this.tokens = new TokenService({
      issuer: env.JWT_ISSUER,
      audience: env.JWT_AUDIENCE,
      signingKey: env.JWT_SIGNING_KEY,
      accessTokenMinutes: env.ACCESS_TOKEN_MINUTES,
    })
    this.apiKeys = new ApiKeyService(this.db, this.redis.main, logger)
    this.authService = new AuthService(this.db, this.tokens, this.passwords, env.REFRESH_TOKEN_DAYS, logger)
    this.audit = new AuditService(this.db)
    this.settings = new DetectorSettingsProvider(this.db)
    this.eventQueue = new EventQueue(this.queueConnection, logger)

    this.alerts = new AlertService(
      this.db,
      this.audit,
      this.notifier,
      new CooldownService(this.redis.main, this.db, logger),
      logger,
    )
    this.ingestion = new IngestionService(this.db, this.eventQueue)
    this.engine = new DetectionEngine(this.db, RULE_DETECTORS, this.settings, this.alerts, logger)
    this.seeder = new DemoSeeder(this.db, this.passwords, logger)

    this.authMiddleware = new AuthMiddleware(this.tokens, this.apiKeys)
    this.errorHandler = new ErrorHandler(logger)
    this.controllers = {
      auth: new AuthController(this.authService, config.isProduction),
      ingestion: new IngestionController(this.ingestion, this.db),
      alerts: new AlertsController(this.db, this.alerts),
      audit: new AuditController(this.db, this.audit),
    }
  }

  createWorkers() {
    const events = new EventProcessor(this.redis.create(), this.engine, this.eventQueue, this.db, this.logger)
    return {
      start: () => events.start(),
      stop: () => events.stop(),
    }
  }

  async dispose() {
    await this.eventQueue.close().catch(() => undefined)
    await this.queueConnection.quit().catch(() => undefined)
    await this.redis.quit()
    await this.db.disconnect()
  }
}
