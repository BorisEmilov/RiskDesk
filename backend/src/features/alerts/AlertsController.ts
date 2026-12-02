// What it is: the alert desk API: filtered list, detail, assign, statuses, comments,
// bulk actions and CSV export.
// Connection: delegates changes to AlertService; reads query Prisma directly.
import type { Prisma } from '@prisma/client'
import { type Request, type Response, Router } from 'express'
import { z } from 'zod'
import { currentOperatorId, currentUser } from '../../common/identity.js'
import { paged, pagination, parse, queryBool, uuidParam } from '../../common/validation.js'
import {
  ALERT_CATEGORIES,
  ALERT_RESOLUTIONS,
  ALERT_STATUSES,
  BULK_ACTIONS,
  DETECTOR_TYPES,
  SEVERITIES,
} from '../../domain/enums.js'
import { NotFoundError } from '../../domain/errors.js'
import type { Database } from '../../infrastructure/database.js'
import { auditEntryDto } from '../audit/AuditController.js'
import { AlertMapper, alertSummaryInclude } from './AlertMapper.js'
import type { AlertService } from './AlertService.js'

const AlertQuery = z.object({
  ...pagination(25, 100),
  status: z.enum(ALERT_STATUSES).optional(),
  openOnly: queryBool,
  severity: z.enum(SEVERITIES).optional(),
  category: z.enum(ALERT_CATEGORIES).optional(),
  detector: z.enum(DETECTOR_TYPES).optional(),
  assignee: z.enum(['me', 'unassigned']).optional(),
  playerId: z.uuid().optional(),
  overdueOnly: queryBool,
  search: z.string().trim().max(100).optional(),
})
type AlertQuery = z.infer<typeof AlertQuery>

const AssignBody = z.object({ userId: z.uuid().nullable() })
const StatusBody = z.object({
  status: z.enum(ALERT_STATUSES),
  resolution: z.enum(ALERT_RESOLUTIONS).default('None'),
  note: z.string().max(2_000).optional(),
})
const CommentBody = z.object({ text: z.string().trim().min(1).max(2_000) })
const BulkBody = z.object({
  alertIds: z.array(z.uuid()).min(1).max(200),
  action: z.enum(BULK_ACTIONS),
  resolution: z.enum(ALERT_RESOLUTIONS).default('None'),
  note: z.string().max(2_000).optional(),
})

export class AlertsController {
  constructor(
    private readonly db: Database,
    private readonly alerts: AlertService,
  ) {}

  router(): Router {
    const r = Router()
    r.get('/', this.list)
    r.get('/export', this.exportCsv) // before '/:id' so that "export" is not taken as an id
    r.post('/bulk', this.bulk)
    r.get('/:id', this.get)
    r.post('/:id/assign', this.assign)
    r.post('/:id/status', this.changeStatus)
    r.post('/:id/comments', this.comment)
    return r
  }

  list = async (req: Request, res: Response) => {
    const q = parse(AlertQuery, req.query)
    const where = this.filter(req, q)
    const [total, rows] = await Promise.all([
      this.db.client.alert.count({ where }),
      this.db.client.alert.findMany({
        where,
        include: alertSummaryInclude,
        // Most severe and urgent first (severity is an ordered ENUM in PostgreSQL)
        orderBy: [{ severity: 'desc' }, { dueAt: 'asc' }],
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])
    const now = new Date()
    res.json(
      paged(
        rows.map((a) => AlertMapper.toSummary(a, now)),
        q.page,
        q.pageSize,
        total,
      ),
    )
  }

  get = async (req: Request, res: Response) => {
    const operatorId = currentOperatorId(req)
    const { id } = parse(uuidParam, req.params)
    const alert = await this.db.client.alert.findFirst({
      where: { id, operatorId },
      include: { ...alertSummaryInclude, player: true },
    })
    if (!alert) throw new NotFoundError('Alert not found.')

    const [timeline, related] = await Promise.all([
      this.db.client.auditEntry.findMany({ where: { operatorId, alertId: id }, orderBy: { id: 'asc' } }),
      this.db.client.alert.findMany({
        where: { playerId: alert.playerId, id: { not: id } },
        include: alertSummaryInclude,
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ])

    res.json({
      summary: AlertMapper.toSummary(alert),
      evidence: alert.evidence,
      player: AlertMapper.toPlayerBrief(alert.player),
      timeline: timeline.map(auditEntryDto),
      relatedAlerts: related.map((a) => AlertMapper.toSummary(a)),
    })
  }

  assign = async (req: Request, res: Response) => {
    const { id } = parse(uuidParam, req.params)
    const { userId } = parse(AssignBody, req.body)
    res.json(await this.alerts.assign(currentUser(req), id, userId))
  }

  changeStatus = async (req: Request, res: Response) => {
    const { id } = parse(uuidParam, req.params)
    res.json(await this.alerts.changeStatus(currentUser(req), id, parse(StatusBody, req.body)))
  }

  comment = async (req: Request, res: Response) => {
    const { id } = parse(uuidParam, req.params)
    const { text } = parse(CommentBody, req.body)
    res.json(await this.alerts.comment(currentUser(req), id, text))
  }

  bulk = async (req: Request, res: Response) => {
    res.json(await this.alerts.bulk(currentUser(req), parse(BulkBody, req.body)))
  }

  /** CSV with UTF-8 BOM (so Excel displays accents correctly) and ";" as separator. */
  exportCsv = async (req: Request, res: Response) => {
    const q = parse(AlertQuery, req.query)
    const rows = await this.db.client.alert.findMany({
      where: this.filter(req, q),
      include: alertSummaryInclude,
      orderBy: { createdAt: 'desc' },
      take: 10_000,
    })
    const csv = (v: unknown) => {
      let s = v === null || v === undefined ? '' : String(v)
      // Prevents "CSV injection": Excel would run text starting with = + - @ as a formula
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
      return `"${s.replaceAll('"', '""')}"`
    }
    const header =
      'Id;Date;Player;Detector;Category;Severity;Status;Resolution;Title;Assignee;Points'
    const lines = rows.map((a) =>
      [
        a.id,
        a.createdAt.toISOString(),
        a.player.externalId,
        a.detector,
        a.category,
        a.severity,
        a.status,
        a.resolution,
        a.title,
        a.assignedTo?.name,
        a.riskPoints,
      ]
        .map(csv)
        .join(';'),
    )
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '')
    res
      .type('text/csv; charset=utf-8')
      .attachment(`alerts-${stamp}.csv`)
      .send(`﻿${[header, ...lines].join('\n')}\n`)
  }

  private filter(req: Request, q: AlertQuery): Prisma.AlertWhereInput {
    const operatorId = currentOperatorId(req)
    const where: Prisma.AlertWhereInput = { operatorId }
    const and: Prisma.AlertWhereInput[] = []
    if (q.status) and.push({ status: q.status })
    if (q.openOnly) and.push({ status: { not: 'Closed' } })
    if (q.severity) where.severity = q.severity
    if (q.category) where.category = q.category
    if (q.detector) where.detector = q.detector
    if (q.playerId) where.playerId = q.playerId
    if (q.overdueOnly) and.push({ status: { not: 'Closed' }, dueAt: { lt: new Date() } })
    if (q.assignee === 'me') where.assignedToId = currentUser(req).id
    else if (q.assignee === 'unassigned') where.assignedToId = null
    if (q.search)
      where.OR = [
        { player: { externalId: q.search } },
        { title: { contains: q.search, mode: 'insensitive' } },
      ]
    if (and.length > 0) where.AND = and
    return where
  }
}
