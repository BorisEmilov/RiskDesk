import type {
  DetectorType,
  EventType,
  IdentifierType,
  KycStatus,
  PlayerStatus,
  WatchlistCategory,
} from '../domain/enums.js'
import type { DetectorConfig } from './DetectorSettingsProvider.js'

export interface EventSnapshot {
  id: string
  operatorId: string
  playerId: string
  type: EventType
  amount: number | null
  currency: string | null
  paymentFingerprint: string | null
  ip: string | null
  deviceId: string | null
  country: string | null
  bonusCode: string | null
  occurredAt: Date
}

export interface PlayerSnapshot {
  id: string
  operatorId: string
  externalId: string
  email: string | null
  fullName: string | null
  status: PlayerStatus
  kycStatus: KycStatus
  lastLoginCountry: string | null
  lastLoginAt: Date | null
  riskScore: number
}

export interface IdentifierKey {
  type: IdentifierType
  value: string
}

export interface LinkedPlayer {
  playerId: string
  externalId: string
  shared: string[]
}

export interface WatchlistCandidate {
  fullName: string
  normalizedName: string
  category: WatchlistCategory
  source: string
}

/** Time windows end at the event timestamp. */
export interface DetectionData {
  countEvents(type: EventType, since: Date): Promise<number>
  sumAmount(type: EventType, since: Date): Promise<number>
  distinctPaymentMethods(since: Date): Promise<number>
  amountsBetween(type: EventType, since: Date, min: number, maxExclusive: number): Promise<number[]>
  lastEvent(type: EventType, since: Date): Promise<EventSnapshot | null>
  findLinked(keys: readonly IdentifierKey[]): Promise<LinkedPlayer[]>
  strongIdentifiers(): Promise<IdentifierKey[]>
  countClaimers(playerIds: readonly string[], bonusCode: string): Promise<number>
  watchlist(): Promise<WatchlistCandidate[]>
}

export interface DetectionContext {
  event: EventSnapshot
  /** State before this event; the engine updates it after detection. */
  player: PlayerSnapshot
  now: Date
  data: DetectionData
}

export interface Finding {
  title: string
  evidence: Record<string, unknown>
}

export interface Detector {
  readonly type: DetectorType
  handles(type: EventType): boolean
  evaluate(ctx: DetectionContext, config: DetectorConfig): Promise<Finding | null>
}

export const hoursAgo = (from: Date, hours: number) => new Date(from.getTime() - hours * 3_600_000)
export const daysAgo = (from: Date, days: number) => hoursAgo(from, days * 24)
export const round1 = (n: number) => Math.round(n * 10) / 10
