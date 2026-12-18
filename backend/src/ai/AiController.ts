import { type Request, type Response, Router } from 'express'
import { currentUser } from '../common/identity.js'
import { parse, uuidParam } from '../common/validation.js'
import { DomainError, NotFoundError } from '../domain/errors.js'
import type { Database } from '../infrastructure/database.js'
import type { AiQueue } from './AiQueue.js'

export class AiController {
  constructor(
    private readonly db: Database,
    private readonly queue: AiQueue | null,
  ) {}

  router(): Router {
    const r = Router()
    r.get('/alerts/:id/analysis', this.latest)
    r.post('/alerts/:id/analysis', this.request)
    return r
  }

  private latest = async (req: Request, res: Response) => {
    const { operatorId } = currentUser(req)
    const { id } = parse(uuidParam, req.params)
    const analysis = await this.db.client.aiAnalysis.findFirst({
      where: { alertId: id, operatorId },
      orderBy: { createdAt: 'desc' },
    })
    res.json({ enabled: this.queue !== null, analysis })
  }

  private request = async (req: Request, res: Response) => {
    const { operatorId } = currentUser(req)
    const { id } = parse(uuidParam, req.params)
    if (!this.queue) throw new DomainError('The AI assistant is disabled (AI_ENABLED=false).')
    const exists = await this.db.client.alert.count({ where: { id, operatorId } })
    if (!exists) throw new NotFoundError('Alert not found.')
    await this.queue.requestTriage(id)
    res.status(202).json({ queued: true })
  }
}
