// What it is: computing the hash of an audit entry (SHA-256 over its content + the previous hash).
// Connection: AuditService uses it when writing and when verifying the chain. Pure, tested logic.
// Important: if you change the payload format, all older entries will stop verifying.
import { createHash } from 'node:crypto'

export const GENESIS_HASH = 'GENESIS'

export interface HashableAuditEntry {
  previousHash: string
  operatorId: string
  kind: string
  actorUserId: string | null
  actorName: string
  alertId: string | null
  playerId: string | null
  message: string
  createdAt: Date
}

export class AuditHasher {
  static compute(e: HashableAuditEntry): string {
    // Millisecond precision: the same one Prisma uses to store dates (timestamp(3))
    const payload = [
      e.previousHash,
      e.operatorId,
      e.kind,
      e.actorUserId ?? '',
      e.actorName,
      e.alertId ?? '',
      e.playerId ?? '',
      e.message,
      e.createdAt.toISOString(),
    ].join('|')
    return createHash('sha256').update(payload, 'utf8').digest('hex')
  }

  /** Walks the entries in order and returns the index of the first one that doesn't match, or -1. */
  static firstBroken(
    entries: readonly (HashableAuditEntry & { hash: string })[],
    expectedPrevious = GENESIS_HASH,
  ): number {
    let previous = expectedPrevious
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!
      if (entry.previousHash !== previous || AuditHasher.compute(entry) !== entry.hash) return i
      previous = entry.hash
    }
    return -1
  }
}
