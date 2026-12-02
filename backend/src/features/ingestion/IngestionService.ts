// What it is: the casino API contract and the ingestion service.
// Connection: IngestionController -> IngestionService -> (PostgreSQL + EventQueue) -> EventProcessor.
//
// Ingestion is fast on purpose: it validates, guarantees idempotency (eventId unique per operator),
// creates the player if new, stores the event and responds 202. The analysis comes later.
import { z } from 'zod'
import { emailField } from '../../common/validation.js'
import { EVENT_TYPES, type EventType } from '../../domain/enums.js'
import { DomainError } from '../../domain/errors.js'
import { type Database, isUniqueViolation } from '../../infrastructure/database.js'
import type { EventQueue } from './EventQueue.js'

const country = z
  .string()
  .trim()
  .length(2)
  .transform((c) => c.toUpperCase())

export const IngestEventSchema = z.object({
  eventId: z.string().trim().min(1).max(100),
  playerId: z.string().trim().min(1).max(100),
  type: z.enum(EVENT_TYPES), // required: no silent default value
  amount: z.number().positive().max(100_000_000).optional(),
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((c) => c.toUpperCase())
    .optional(),
  paymentFingerprint: z.string().trim().max(128).optional(),
  ip: z.string().trim().max(45).optional(),
  deviceId: z.string().trim().max(128).optional(),
  country: country.optional(),
  bonusCode: z.string().trim().max(50).optional(),
  occurredAt: z.iso.datetime({ offset: true }).optional(),
  profile: z
    .object({
      email: emailField.optional(),
      fullName: z.string().trim().max(150).optional(),
      dateOfBirth: z.iso.date().optional(),
      country: country.optional(),
    })
    .optional(),
})
export type IngestEventInput = z.infer<typeof IngestEventSchema>

export interface IngestResponse {
  eventId: string | null
  duplicate: boolean
}

const MONEY_EVENTS: readonly EventType[] = ['Deposit', 'Withdrawal', 'Bet', 'Win']

export class IngestionService {
  constructor(
    private readonly db: Database,
    private readonly queue: EventQueue,
  ) {}

  async ingest(operatorId: string, input: IngestEventInput): Promise<IngestResponse> {
    if (MONEY_EVENTS.includes(input.type) && !input.amount)
      throw new DomainError(`${input.type} events require an amount greater than zero.`)

    // Two attempts: if another request creates the same player (or event) at the same time, the second
    // attempt finds what the other one stored instead of failing
    for (let attempt = 0; ; attempt++) {
      try {
        const result = await this.tryIngest(operatorId, input)
        if (result.eventId) await this.queue.enqueue(result.eventId)
        return result
      } catch (err) {
        if (attempt === 0 && isUniqueViolation(err)) continue
        throw err
      }
    }
  }

  private tryIngest(operatorId: string, input: IngestEventInput): Promise<IngestResponse> {
    return this.db.inTransaction(async (tx) => {
      const existing = await tx.casinoEvent.findUnique({
        where: { operatorId_externalEventId: { operatorId, externalEventId: input.eventId } },
        select: { id: true },
      })
      if (existing) return { eventId: null, duplicate: true }

      const occurredAt = input.occurredAt ? new Date(input.occurredAt) : new Date()
      const profile = input.profile
      const profileData = {
        ...(profile?.email ? { email: profile.email } : {}),
        ...(profile?.fullName ? { fullName: profile.fullName } : {}),
        ...(profile?.dateOfBirth ? { dateOfBirth: new Date(`${profile.dateOfBirth}T00:00:00Z`) } : {}),
        ...(profile?.country ? { country: profile.country } : {}),
      }

      const player = await tx.player.upsert({
        where: { operatorId_externalId: { operatorId, externalId: input.playerId } },
        update: profileData,
        create: {
          operatorId,
          externalId: input.playerId,
          registeredAt: occurredAt,
          lastSeenAt: occurredAt,
          ...profileData,
        },
        select: { id: true },
      })

      const event = await tx.casinoEvent.create({
        data: {
          operatorId,
          playerId: player.id,
          externalEventId: input.eventId,
          type: input.type,
          amount: input.amount ?? null,
          currency: input.currency ?? null,
          paymentFingerprint: input.paymentFingerprint ?? null,
          ip: input.ip ?? null,
          deviceId: input.deviceId ?? null,
          country: input.country ?? null,
          bonusCode: input.bonusCode ?? null,
          occurredAt,
        },
        select: { id: true },
      })
      return { eventId: event.id, duplicate: false }
    })
  }
}
