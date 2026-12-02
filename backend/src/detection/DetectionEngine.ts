// What it is: orchestrates the analysis of an event: identifiers -> detectors -> alerts -> state.
// Connection: EventProcessor invokes it for every job in the queue; it uses IdentifierTracker,
// DetectorSettingsProvider, the rule detectors and AlertService.
//
// Order matters:
//  1. Identifiers are stored (so that the link queries can see them).
//  2. Detectors run with the player's PREVIOUS state (account takeover needs the country of the
//     previous login). A failing detector does not prevent the others from running.
//  3. Alerts are created. If this fails, the event is NOT marked as processed: BullMQ retries
//     and the cooldown prevents duplicating the alerts that were already created.
//  4. The player's state is updated and the event is marked as processed (in a transaction).
import type { AlertService } from '../features/alerts/AlertService.js'
import type { Database } from '../infrastructure/database.js'
import type { Logger } from '../infrastructure/logger.js'
import type { DetectionContext, Detector, Finding, PlayerSnapshot } from './DetectionContext.js'
import type { DetectorConfig, DetectorSettingsProvider } from './DetectorSettingsProvider.js'
import { IdentifierTracker } from './Linking.js'
import { PrismaDetectionData, toEventSnapshot } from './PrismaDetectionData.js'

export class DetectionEngine {
  constructor(
    private readonly db: Database,
    private readonly detectors: readonly Detector[],
    private readonly settings: DetectorSettingsProvider,
    private readonly alerts: AlertService,
    private readonly logger: Logger,
  ) {}

  async process(eventId: string): Promise<void> {
    const row = await this.db.client.casinoEvent.findFirst({
      where: { id: eventId, processedAt: null },
      include: { player: true },
    })
    if (!row) return // already processed (or does not exist): enqueuing twice is harmless

    const event = toEventSnapshot(row)
    const p = row.player
    const player: PlayerSnapshot = {
      id: p.id,
      operatorId: p.operatorId,
      externalId: p.externalId,
      email: p.email,
      fullName: p.fullName,
      status: p.status,
      kycStatus: p.kycStatus,
      lastLoginCountry: p.lastLoginCountry,
      lastLoginAt: p.lastLoginAt,
      riskScore: p.riskScore,
    }

    await IdentifierTracker.track(this.db.client, event, player)

    const configs = await this.settings.get(event.operatorId)
    const ctx: DetectionContext = {
      event,
      player,
      now: event.occurredAt,
      data: new PrismaDetectionData(this.db.client, event.operatorId, player.id, event.occurredAt),
    }

    const findings: { config: DetectorConfig; finding: Finding }[] = []
    for (const detector of this.detectors) {
      const config = configs.get(detector.type)
      if (!config?.isEnabled || !detector.handles(event.type)) continue
      try {
        const finding = await detector.evaluate(ctx, config)
        if (finding) findings.push({ config, finding })
      } catch (err) {
        this.logger.error({ err, detector: detector.type, eventId }, 'Detector failed')
      }
    }

    for (const { config, finding } of findings) await this.alerts.raise(player, config, finding)

    const loginLike = event.type === 'Login' || event.type === 'Registration'
    await this.db.inTransaction(async (tx) => {
      await tx.player.update({
        where: { id: player.id },
        data: {
          ...(event.occurredAt > p.lastSeenAt ? { lastSeenAt: event.occurredAt } : {}),
          ...(loginLike && event.country
            ? { lastLoginCountry: event.country, lastLoginAt: event.occurredAt }
            : {}),
        },
      })
      await tx.casinoEvent.update({ where: { id: event.id }, data: { processedAt: new Date() } })
    })
  }
}
