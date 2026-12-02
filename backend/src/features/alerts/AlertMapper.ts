// What it is: the alert desk contracts (DTOs) and the conversion from Prisma rows.
// Connection: AlertService and AlertsController return these objects; the frontend types them in types.ts.
import { AlertWorkflow } from '../../domain/AlertWorkflow.js'
import type {
  AlertCategory,
  AlertResolution,
  AlertStatus,
  DetectorType,
  KycStatus,
  PlayerStatus,
  Severity,
} from '../../domain/enums.js'

/** Relations the summary needs: always the same ones, so no query forgets one. */
export const alertSummaryInclude = {
  player: { select: { externalId: true, riskScore: true } },
  assignedTo: { select: { name: true } },
} as const

export interface AlertRow {
  id: string
  playerId: string
  detector: DetectorType
  category: AlertCategory
  severity: Severity
  status: AlertStatus
  resolution: AlertResolution
  title: string
  riskPoints: number
  assignedToId: string | null
  dueAt: Date
  createdAt: Date
  updatedAt: Date
  player: { externalId: string; riskScore: number }
  assignedTo: { name: string } | null
}

export interface AlertSummaryDto {
  id: string
  playerId: string
  playerExternalId: string
  playerRiskScore: number
  detector: DetectorType
  category: AlertCategory
  severity: Severity
  status: AlertStatus
  resolution: AlertResolution
  title: string
  riskPoints: number
  assignedToId: string | null
  assignedToName: string | null
  dueAt: string
  isOverdue: boolean
  createdAt: string
  updatedAt: string
}

export interface PlayerBriefDto {
  id: string
  externalId: string
  fullName: string | null
  email: string | null
  country: string | null
  status: PlayerStatus
  kycStatus: KycStatus
  withdrawalsFrozen: boolean
  bonusesBlocked: boolean
  riskScore: number
}

export class AlertMapper {
  static toSummary(a: AlertRow, now = new Date()): AlertSummaryDto {
    return {
      id: a.id,
      playerId: a.playerId,
      playerExternalId: a.player.externalId,
      playerRiskScore: a.player.riskScore,
      detector: a.detector,
      category: a.category,
      severity: a.severity,
      status: a.status,
      resolution: a.resolution,
      title: a.title,
      riskPoints: a.riskPoints,
      assignedToId: a.assignedToId,
      assignedToName: a.assignedTo?.name ?? null,
      dueAt: a.dueAt.toISOString(),
      isOverdue: AlertWorkflow.isOverdue(a, now),
      createdAt: a.createdAt.toISOString(),
      updatedAt: a.updatedAt.toISOString(),
    }
  }

  static toPlayerBrief(p: PlayerBriefDto): PlayerBriefDto {
    return {
      id: p.id,
      externalId: p.externalId,
      fullName: p.fullName,
      email: p.email,
      country: p.country,
      status: p.status,
      kycStatus: p.kycStatus,
      withdrawalsFrozen: p.withdrawalsFrozen,
      bonusesBlocked: p.bonusesBlocked,
      riskScore: p.riskScore,
    }
  }
}
