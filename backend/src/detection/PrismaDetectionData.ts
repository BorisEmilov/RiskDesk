// What it is: the DetectionData implementation on PostgreSQL (Prisma).
// Connection: DetectionEngine creates one per event. Window queries use the index
// (playerId, type, occurredAt): summing 7 days of deposits is instant even with millions
// of events. The current event is already stored, so it is included in the sums.
import type { EventType } from '../domain/enums.js'
import { type Db, toNumber } from '../infrastructure/database.js'
import type {
  DetectionData,
  EventSnapshot,
  IdentifierKey,
  LinkedPlayer,
  WatchlistCandidate,
} from './DetectionContext.js'
import { IdentifierTracker } from './Linking.js'

type EventRow = {
  id: string
  operatorId: string
  playerId: string
  type: EventType
  amount: { toNumber(): number } | null
  currency: string | null
  paymentFingerprint: string | null
  ip: string | null
  deviceId: string | null
  country: string | null
  bonusCode: string | null
  occurredAt: Date
}

export const toEventSnapshot = (e: EventRow): EventSnapshot => ({
  id: e.id,
  operatorId: e.operatorId,
  playerId: e.playerId,
  type: e.type,
  amount: e.amount === null ? null : e.amount.toNumber(),
  currency: e.currency,
  paymentFingerprint: e.paymentFingerprint,
  ip: e.ip,
  deviceId: e.deviceId,
  country: e.country,
  bonusCode: e.bonusCode,
  occurredAt: e.occurredAt,
})

export class PrismaDetectionData implements DetectionData {
  constructor(
    private readonly db: Db,
    private readonly operatorId: string,
    private readonly playerId: string,
    /** End of the windows: the moment of the analyzed event. */
    private readonly until: Date,
  ) {}

  private window(type: EventType, since: Date) {
    return { playerId: this.playerId, type, occurredAt: { gte: since, lte: this.until } }
  }

  countEvents(type: EventType, since: Date) {
    return this.db.casinoEvent.count({ where: this.window(type, since) })
  }

  async sumAmount(type: EventType, since: Date) {
    const r = await this.db.casinoEvent.aggregate({ where: this.window(type, since), _sum: { amount: true } })
    return toNumber(r._sum.amount)
  }

  async distinctPaymentMethods(since: Date) {
    const rows = await this.db.casinoEvent.findMany({
      where: { ...this.window('Deposit', since), paymentFingerprint: { not: null } },
      distinct: ['paymentFingerprint'],
      select: { paymentFingerprint: true },
    })
    return rows.length
  }

  async amountsBetween(type: EventType, since: Date, min: number, maxExclusive: number) {
    const rows = await this.db.casinoEvent.findMany({
      where: { ...this.window(type, since), amount: { gte: min, lt: maxExclusive } },
      orderBy: { occurredAt: 'asc' },
      select: { amount: true },
    })
    return rows.map((r) => toNumber(r.amount))
  }

  async lastEvent(type: EventType, since: Date) {
    const row = await this.db.casinoEvent.findFirst({
      where: this.window(type, since),
      orderBy: { occurredAt: 'desc' },
    })
    return row ? toEventSnapshot(row) : null
  }

  findLinked(keys: readonly IdentifierKey[]): Promise<LinkedPlayer[]> {
    return IdentifierTracker.findLinked(this.db, this.operatorId, this.playerId, keys)
  }

  /** The player's strong identifiers: no IP, which is shared on public networks (wifi, mobile). */
  async strongIdentifiers(): Promise<IdentifierKey[]> {
    const rows = await this.db.playerIdentifier.findMany({
      where: { playerId: this.playerId, type: { not: 'Ip' } },
      select: { type: true, value: true },
    })
    return rows
  }

  async countClaimers(playerIds: readonly string[], bonusCode: string) {
    if (playerIds.length === 0) return 0
    const rows = await this.db.casinoEvent.findMany({
      where: { playerId: { in: [...playerIds] }, type: 'BonusClaim', bonusCode },
      distinct: ['playerId'],
      select: { playerId: true },
    })
    return rows.length
  }

  watchlist(): Promise<WatchlistCandidate[]> {
    // For very large lists you would pre-filter in SQL with the pg_trgm extension (trigram similarity)
    return this.db.watchlistEntry.findMany({
      where: { operatorId: this.operatorId },
      select: { fullName: true, normalizedName: true, category: true, source: true },
    })
  }
}
