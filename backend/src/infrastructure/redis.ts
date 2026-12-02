// What it is: the Redis connections (ioredis). Redis is used for four things: API key cache,
// atomic alert cooldown, BullMQ queues and the Socket.IO adapter between instances.
// Connection: container.ts creates one instance and shares it.
import { Redis } from 'ioredis'
import type { Logger } from './logger.js'

export class RedisConnections {
  /** General-purpose connection (cache, cooldown). Fails fast if Redis doesn't respond. */
  readonly main: Redis

  constructor(
    private readonly url: string,
    logger: Logger,
  ) {
    this.main = new Redis(url, { maxRetriesPerRequest: 1, connectTimeout: 2_000, commandTimeout: 1_000 })
    this.main.on('error', (err: Error) => logger.warn({ err: err.message }, 'Redis unavailable'))
  }

  /**
   * New connection for BullMQ or Socket.IO. BullMQ requires maxRetriesPerRequest: null because its
   * blocking commands must wait indefinitely for Redis to come back.
   */
  create(): Redis {
    return new Redis(this.url, { maxRetriesPerRequest: null })
  }

  async quit() {
    await this.main.quit().catch(() => undefined)
  }
}
