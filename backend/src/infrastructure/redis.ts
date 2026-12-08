import { Redis } from 'ioredis'
import type { Logger } from './logger.js'

export class RedisConnections {
  readonly main: Redis

  constructor(
    private readonly url: string,
    logger: Logger,
  ) {
    this.main = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 2_000, commandTimeout: 1_000 })
    this.main.on('error', (err: Error) => logger.warn({ err: err.message }, 'Redis unavailable'))
  }

  // BullMQ needs maxRetriesPerRequest: null for its blocking commands
  create(): Redis {
    return new Redis(this.url, { maxRetriesPerRequest: null })
  }

  async quit() {
    await this.main.quit().catch(() => undefined)
  }
}
