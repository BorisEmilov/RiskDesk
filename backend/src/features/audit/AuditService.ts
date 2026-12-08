import type { Actor } from '../../common/identity.js'
import { AuditHasher, GENESIS_HASH } from '../../domain/AuditHasher.js'
import type { AuditKind } from '../../domain/enums.js'
import type { Database, Tx } from '../../infrastructure/database.js'

export interface AuditInput {
  operatorId: string
  kind: AuditKind
  actor: Actor
  message: string
  alertId?: string | null
  playerId?: string | null
}

export interface AuditVerification {
  isValid: boolean
  checked: number
  brokenAtId: number | null
}

export class AuditService {
  private static readonly BATCH = 1_000

  constructor(private readonly db: Database) {}

  async append(tx: Tx, input: AuditInput): Promise<void> {
    // Serializes appends per operator so the hash chain never forks; released on commit/rollback
    await tx.$queryRaw`
      SELECT 1 AS locked
      FROM (SELECT pg_advisory_xact_lock(hashtextextended(${input.operatorId}::text, 0))) AS l`

    const last = await tx.auditEntry.findFirst({
      where: { operatorId: input.operatorId },
      orderBy: { id: 'desc' },
      select: { hash: true },
    })

    const entry = {
      operatorId: input.operatorId,
      kind: input.kind,
      actorUserId: input.actor.userId,
      actorName: input.actor.name,
      alertId: input.alertId ?? null,
      playerId: input.playerId ?? null,
      message: input.message.slice(0, 2_000),
      createdAt: new Date(),
      previousHash: last?.hash ?? GENESIS_HASH,
    }
    await tx.auditEntry.create({ data: { ...entry, hash: AuditHasher.compute(entry) } })
  }

  async verify(operatorId: string): Promise<AuditVerification> {
    let previous = GENESIS_HASH
    let checked = 0
    let cursor = 0

    for (;;) {
      const batch = await this.db.client.auditEntry.findMany({
        where: { operatorId, id: { gt: cursor } },
        orderBy: { id: 'asc' },
        take: AuditService.BATCH,
      })
      if (batch.length === 0) return { isValid: true, checked, brokenAtId: null }

      const broken = AuditHasher.firstBroken(batch, previous)
      if (broken >= 0) return { isValid: false, checked: checked + broken + 1, brokenAtId: batch[broken]!.id }

      checked += batch.length
      const lastEntry = batch[batch.length - 1]!
      previous = lastEntry.hash
      cursor = lastEntry.id
    }
  }
}
