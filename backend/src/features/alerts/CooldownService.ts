// What it is: the alert cooldown. Avoids "alert fatigue": a player who deposits ten times
// in a row should not generate ten identical alerts from the same detector.
// Connection: AlertService.raise() checks it before creating each alert.
//
// SET key 1 EX <seconds> NX is ATOMIC in Redis: only one process manages to create the key. If Redis
// doesn't respond, plan B is to ask PostgreSQL whether there is an identical alert within the cooldown.
import type { Redis } from 'ioredis'
import type { DetectorType } from '../../domain/enums.js'
import type { Database } from '../../infrastructure/database.js'
import type { Logger } from '../../infrastructure/logger.js'

export class CooldownService {
  constructor(
    private readonly redis: Redis,
    private readonly db: Database,
    private readonly logger: Logger,
  ) {}

  private static key(operatorId: string, detector: DetectorType, playerId: string) {
    return `rd:cooldown:${operatorId}:${detector}:${playerId}`
  }

  async tryAcquire(
    operatorId: string,
    detector: DetectorType,
    playerId: string,
    hours: number,
  ): Promise<boolean> {
    if (hours <= 0) return true
    try {
      const result = await this.redis.set(
        CooldownService.key(operatorId, detector, playerId),
        '1',
        'EX',
        Math.round(hours * 3600),
        'NX',
      )
      return result === 'OK'
    } catch (err) {
      this.logger.warn({ err }, 'Redis unavailable for the cooldown; falling back to the database')
      const since = new Date(Date.now() - hours * 3_600_000)
      const recent = await this.db.client.alert.count({
        where: { playerId, detector, createdAt: { gte: since } },
      })
      return recent === 0
    }
  }

  /** If creating the alert fails, we release the key so that a retry can create it. */
  async release(operatorId: string, detector: DetectorType, playerId: string) {
    await this.redis.del(CooldownService.key(operatorId, detector, playerId)).catch(() => undefined)
  }
}
