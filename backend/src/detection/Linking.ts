// What it is: extraction and storage of identifiers, and lookup of linked accounts.
// Connection: DetectionEngine calls track() on every event; PrismaDetectionData and PlayerService
// use findLinked() (multi-account/bonus detectors and the 360 view graph).
//
// Two players that share an identifier (device, payment method, email or IP) become
// linked: they are an edge of a graph whose nodes are accounts.
import type { Db } from '../infrastructure/database.js'
import type { EventSnapshot, IdentifierKey, LinkedPlayer, PlayerSnapshot } from './DetectionContext.js'

export class IdentifierTracker {
  static extract(
    ev: Pick<EventSnapshot, 'type' | 'deviceId' | 'ip' | 'paymentFingerprint'>,
    player: Pick<PlayerSnapshot, 'email'>,
  ): IdentifierKey[] {
    const keys: IdentifierKey[] = []
    if (ev.deviceId?.trim()) keys.push({ type: 'Device', value: ev.deviceId.trim() })
    if (ev.ip?.trim()) keys.push({ type: 'Ip', value: ev.ip.trim() })
    if (ev.paymentFingerprint?.trim())
      keys.push({ type: 'PaymentMethod', value: ev.paymentFingerprint.trim() })
    if (ev.type === 'Registration' && player.email?.trim())
      keys.push({ type: 'Email', value: player.email.trim() })
    return keys
  }

  /** Stores (or refreshes) the event's identifiers: upsert on (player, type, value). */
  static async track(db: Db, ev: EventSnapshot, player: PlayerSnapshot): Promise<void> {
    for (const key of IdentifierTracker.extract(ev, player)) {
      await db.playerIdentifier.upsert({
        where: { playerId_type_value: { playerId: player.id, type: key.type, value: key.value } },
        update: { lastSeenAt: ev.occurredAt },
        create: {
          operatorId: player.operatorId,
          playerId: player.id,
          type: key.type,
          value: key.value,
          firstSeenAt: ev.occurredAt,
          lastSeenAt: ev.occurredAt,
        },
      })
    }
  }

  /** Other accounts of the operator that share any of the given identifiers. */
  static async findLinked(
    db: Db,
    operatorId: string,
    playerId: string,
    keys: readonly IdentifierKey[],
  ): Promise<LinkedPlayer[]> {
    if (keys.length === 0) return []
    const values = [...new Set(keys.map((k) => k.value))]

    // Uses the (operatorId, value) index. A JOIN brings the other player's externalId.
    const rows = await db.playerIdentifier.findMany({
      where: { operatorId, playerId: { not: playerId }, value: { in: values } },
      select: { playerId: true, type: true, value: true, player: { select: { externalId: true } } },
    })

    // The type must match too (the value "abc" as an IP is not the same data as "abc" as a device)
    const wanted = new Set(keys.map((k) => `${k.type}|${k.value}`))
    const grouped = new Map<string, LinkedPlayer>()
    for (const r of rows) {
      if (!wanted.has(`${r.type}|${r.value}`)) continue
      const linked = grouped.get(r.playerId) ?? {
        playerId: r.playerId,
        externalId: r.player.externalId,
        shared: [],
      }
      const label = `${r.type}: ${r.value}`
      if (!linked.shared.includes(label)) linked.shared.push(label)
      grouped.set(r.playerId, linked)
    }
    return [...grouped.values()]
  }
}
