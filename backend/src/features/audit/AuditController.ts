// What it is: paginated query of the audit log and verification of its integrity.
// Connection: AuditService (verification); the frontend uses it on the Audit page.
import { type Request, type Response, Router } from 'express'
import { z } from 'zod'
import { currentOperatorId } from '../../common/identity.js'
import { paged, pagination, parse } from '../../common/validation.js'
import { AUDIT_KINDS } from '../../domain/enums.js'
import type { Database } from '../../infrastructure/database.js'
import type { AuditService } from './AuditService.js'

const AuditQuery = z.object({ ...pagination(50, 200), kind: z.enum(AUDIT_KINDS).optional() })

export const auditEntryDto = (e: {
  id: number
  kind: string
  actorName: string
  alertId: string | null
  playerId: string | null
  message: string
  createdAt: Date
  hash: string
}) => ({
  id: e.id,
  kind: e.kind,
  actorName: e.actorName,
  alertId: e.alertId,
  playerId: e.playerId,
  message: e.message,
  createdAt: e.createdAt.toISOString(),
  hash: e.hash,
})

export class AuditController {
  constructor(
    private readonly db: Database,
    private readonly audit: AuditService,
  ) {}

  router(): Router {
    const r = Router()
    r.get('/', this.list)
    r.get('/verify', this.verify)
    return r
  }

  list = async (req: Request, res: Response) => {
    const operatorId = currentOperatorId(req)
    const q = parse(AuditQuery, req.query)
    const where = { operatorId, ...(q.kind ? { kind: q.kind } : {}) }
    const [total, rows] = await Promise.all([
      this.db.client.auditEntry.count({ where }),
      this.db.client.auditEntry.findMany({
        where,
        orderBy: { id: 'desc' },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
    ])
    res.json(paged(rows.map(auditEntryDto), q.page, q.pageSize, total))
  }

  verify = async (req: Request, res: Response) => {
    res.json(await this.audit.verify(currentOperatorId(req)))
  }
}
