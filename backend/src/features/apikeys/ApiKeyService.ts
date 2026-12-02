// What it is: generation of the casino's API keys and their resolution with a Redis cache.
// Connection: AuthMiddleware.requireApiKey uses it on every casino request; SettingsController
// rotates it; AuthService generates the first one when registering an operator.
// We only store the SHA-256 hash of the key: whoever reads the database cannot use it.
import { createHash, randomBytes } from 'node:crypto'
import type { Redis } from 'ioredis'
import type { Database } from '../../infrastructure/database.js'
import type { Logger } from '../../infrastructure/logger.js'

export class ApiKeyService {
  private static readonly TTL_SECONDS = 5 * 60
  private static readonly cacheKey = (hash: string) => `rd:apikey:${hash}`

  constructor(
    private readonly db: Database,
    private readonly redis: Redis,
    private readonly logger: Logger,
  ) {}

  static generate(): string {
    return `rd_sk_${randomBytes(24).toString('hex')}`
  }

  static hash(key: string): string {
    return createHash('sha256').update(key, 'utf8').digest('hex')
  }

  static prefix(key: string): string {
    return key.slice(0, 12)
  }

  /** Returns the id of the operator that owns the key, or null if it does not exist. */
  async resolve(apiKey: string): Promise<string | null> {
    const hash = ApiKeyService.hash(apiKey)
    try {
      const cached = await this.redis.get(ApiKeyService.cacheKey(hash))
      if (cached) return cached
    } catch (err) {
      this.logger.warn({ err }, 'Redis unavailable while validating API key; falling back to the database')
    }

    const op = await this.db.client.operator.findUnique({ where: { apiKeyHash: hash }, select: { id: true } })
    if (!op) return null

    try {
      await this.redis.set(ApiKeyService.cacheKey(hash), op.id, 'EX', ApiKeyService.TTL_SECONDS)
    } catch (err) {
      this.logger.warn({ err }, 'Could not cache the API key')
    }
    return op.id
  }

  /** After rotating, the old key stops working immediately (we don't wait for the cache to expire). */
  async invalidate(hash: string | null) {
    if (!hash) return
    try {
      await this.redis.del(ApiKeyService.cacheKey(hash))
    } catch (err) {
      this.logger.warn({ err }, 'Could not invalidate the cached API key')
    }
  }
}
