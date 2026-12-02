// What it is: the heart of the alert desk. Creates alerts (from the detectors) and runs
// every analyst operation: assign, change status, comment and bulk actions.
// Connection: DetectionEngine calls raise(); AlertsController calls the rest.
//
// Every operation follows the same pattern:
//  1. Load the alert filtering by operator (another client's alert is never touched).
//  2. Validate business permissions (only an Admin closes escalated alerts).
//  3. In a transaction: apply the domain rule, recompute the player's risk and audit.
//  4. After COMMIT: notify in real time (never before: it could be rolled back).
import type { Prisma } from '@prisma/client'
import { Actor, type AuthUser, isAdmin } from '../../common/identity.js'
import type { Finding } from '../../detection/DetectionContext.js'
import type { DetectorConfig } from '../../detection/DetectorSettingsProvider.js'
import { AlertWorkflow } from '../../domain/AlertWorkflow.js'
import type { AlertResolution, AlertStatus, BulkAction } from '../../domain/enums.js'
import { AppError, ConflictError, DomainError, ForbiddenError, NotFoundError } from '../../domain/errors.js'
import type { Database, Tx } from '../../infrastructure/database.js'
import type { Logger } from '../../infrastructure/logger.js'
import type { RealtimeNotifier } from '../../realtime/RealtimeNotifier.js'
import type { AuditService } from '../audit/AuditService.js'
import { AlertMapper, type AlertSummaryDto, alertSummaryInclude } from './AlertMapper.js'
import type { CooldownService } from './CooldownService.js'

export interface ChangeStatusInput {
  status: AlertStatus
  resolution: AlertResolution
  note?: string | undefined
}

export interface BulkInput {
  alertIds: string[]
  action: BulkAction
  resolution: AlertResolution
  note?: string | undefined
}

export interface BulkResult {
  succeeded: number
  failed: number
  errors: string[]
}

const RISK_WINDOW_DAYS = 90
const CONCURRENCY_MESSAGE = 'Someone else modified this alert at the same time. Reload and try again.'

export class AlertService {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
    private readonly notifier: RealtimeNotifier,
    private readonly cooldown: CooldownService,
    private readonly logger: Logger,
  ) {}

  // ---------------- Creation from the detectors ----------------

  async raise(
    player: { id: string; operatorId: string; externalId: string },
    config: DetectorConfig,
    finding: Finding,
  ): Promise<AlertSummaryDto | null> {
    const def = config.definition
    if (!(await this.cooldown.tryAcquire(player.operatorId, def.type, player.id, config.cooldownHours)))
      return null

    let alertId: string
    try {
      alertId = await this.db.inTransaction(async (tx) => {
        const alert = await tx.alert.create({
          data: {
            operatorId: player.operatorId,
            playerId: player.id,
            detector: def.type,
            category: def.category,
            severity: config.severity,
            title: finding.title.slice(0, 200),
            evidence: finding.evidence as Prisma.InputJsonObject,
            riskPoints: config.riskPoints,
            dueAt: AlertWorkflow.dueAt(config.severity),
          },
          select: { id: true },
        })
        await this.recomputeRisk(tx, player.id)
        await this.audit.append(tx, {
          operatorId: player.operatorId,
          kind: 'AlertCreated',
          actor: Actor.system,
          message: `${def.name}: ${finding.title}`,
          alertId: alert.id,
          playerId: player.id,
        })
        return alert.id
      })
    } catch (err) {
      await this.cooldown.release(player.operatorId, def.type, player.id)
      throw err
    }

    this.logger.info({ detector: def.type, player: player.externalId }, 'Alert created')
    const summary = await this.summary(player.operatorId, alertId)
    this.notifier.alertCreated(player.operatorId, summary)
    return summary
  }

  // ---------------- Analyst operations ----------------

  async assign(user: AuthUser, alertId: string, assigneeId: string | null): Promise<AlertSummaryDto> {
    const alert = await this.load(user.operatorId, alertId)
    if (!isAdmin(user) && assigneeId !== null && assigneeId !== user.id)
      throw new ForbiddenError('Only an administrator can assign alerts to someone else.')
    AlertWorkflow.assertCanAssign(alert.status)

    const assignee = assigneeId
      ? await this.db.client.user.findFirst({
          where: { id: assigneeId, operatorId: user.operatorId, isActive: true },
        })
      : null
    if (assigneeId && !assignee) throw new NotFoundError('User not found.')

    await this.db.inTransaction(async (tx) => {
      await this.updateVersioned(tx, alert, { assignedToId: assigneeId })
      await this.audit.append(tx, {
        operatorId: user.operatorId,
        kind: 'AlertAssigned',
        actor: Actor.from(user),
        message: assignee ? `Assigned to ${assignee.name}` : 'Assignment removed',
        alertId: alert.id,
        playerId: alert.playerId,
      })
    })
    return this.notifyUpdated(user.operatorId, alert.id)
  }

  async changeStatus(user: AuthUser, alertId: string, input: ChangeStatusInput): Promise<AlertSummaryDto> {
    const alert = await this.load(user.operatorId, alertId)
    const note = input.note?.trim() ?? ''

    if (input.status === 'Closed') {
      if (note.length < 5)
        throw new DomainError('To close an alert, write a justification (at least 5 characters).')
      if (alert.status === 'Escalated' && !isAdmin(user))
        throw new ForbiddenError(
          'Only an administrator can close an escalated alert (four-eyes principle).',
        )
    }
    const change = AlertWorkflow.changeStatus(alert.status, input.status, input.resolution)

    await this.db.inTransaction(async (tx) => {
      await this.updateVersioned(tx, alert, change)
      await this.recomputeRisk(tx, alert.playerId) // a false positive stops adding risk immediately
      const message =
        `${alert.status} -> ${change.status}` +
        (change.status === 'Closed' ? ` (${change.resolution})` : '') +
        (note ? `. ${note}` : '')
      await this.audit.append(tx, {
        operatorId: user.operatorId,
        kind: 'AlertStatusChanged',
        actor: Actor.from(user),
        message,
        alertId: alert.id,
        playerId: alert.playerId,
      })
    })
    return this.notifyUpdated(user.operatorId, alert.id)
  }

  async comment(user: AuthUser, alertId: string, text: string): Promise<AlertSummaryDto> {
    const alert = await this.load(user.operatorId, alertId)
    // Comments are audit entries: an alert's history is its audited timeline
    await this.db.inTransaction((tx) =>
      this.audit.append(tx, {
        operatorId: user.operatorId,
        kind: 'AlertCommented',
        actor: Actor.from(user),
        message: text.trim(),
        alertId: alert.id,
        playerId: alert.playerId,
      }),
    )
    return this.notifyUpdated(user.operatorId, alert.id)
  }

  async bulk(user: AuthUser, input: BulkInput): Promise<BulkResult> {
    let succeeded = 0
    const errors: string[] = []
    // Each alert in its own transaction: one failure doesn't block the rest
    for (const id of new Set(input.alertIds)) {
      try {
        if (input.action === 'AssignToMe') await this.assign(user, id, user.id)
        else if (input.action === 'Escalate')
          await this.changeStatus(user, id, { status: 'Escalated', resolution: 'None', note: input.note })
        else
          await this.changeStatus(user, id, {
            status: 'Closed',
            resolution: input.resolution,
            note: input.note,
          })
        succeeded++
      } catch (err) {
        if (!(err instanceof AppError)) throw err // unexpected errors do propagate (500)
        errors.push(`${id.slice(0, 8)}: ${err.message}`)
      }
    }
    return { succeeded, failed: errors.length, errors }
  }

  // ---------------- Utilidades ----------------

  /** Risk 0-100: sum of the points of the 90-day alerts that are not false positives. */
  async recomputeRisk(tx: Tx, playerId: string) {
    const since = new Date(Date.now() - RISK_WINDOW_DAYS * 24 * 3_600_000)
    const agg = await tx.alert.aggregate({
      where: { playerId, createdAt: { gte: since }, resolution: { not: 'FalsePositive' } },
      _sum: { riskPoints: true },
    })
    await tx.player.update({
      where: { id: playerId },
      data: { riskScore: Math.min(100, agg._sum.riskPoints ?? 0) },
    })
  }

  async summary(operatorId: string, alertId: string): Promise<AlertSummaryDto> {
    const alert = await this.db.client.alert.findFirst({
      where: { id: alertId, operatorId },
      include: alertSummaryInclude,
    })
    if (!alert) throw new NotFoundError('Alert not found.')
    return AlertMapper.toSummary(alert)
  }

  /** Re-reads the alert (with the player's risk already recomputed) and notifies the team. */
  async notifyUpdated(operatorId: string, alertId: string): Promise<AlertSummaryDto> {
    const dto = await this.summary(operatorId, alertId)
    this.notifier.alertUpdated(operatorId, dto)
    return dto
  }

  private async load(operatorId: string, alertId: string) {
    const alert = await this.db.client.alert.findFirst({
      where: { id: alertId, operatorId },
      select: { id: true, playerId: true, status: true, version: true },
    })
    if (!alert) throw new NotFoundError('Alert not found.')
    return alert
  }

  /**
   * Optimistic concurrency: only updates if nobody has changed the alert since we read it.
   * If two analysts act at the same time, the second gets 409 instead of overwriting the first.
   */
  private async updateVersioned(
    tx: Tx,
    alert: { id: string; version: number },
    data: Prisma.AlertUncheckedUpdateManyInput,
  ) {
    const result = await tx.alert.updateMany({
      where: { id: alert.id, version: alert.version },
      data: { ...data, updatedAt: new Date(), version: { increment: 1 } },
    })
    if (result.count === 0) throw new ConflictError(CONCURRENCY_MESSAGE)
  }
}
