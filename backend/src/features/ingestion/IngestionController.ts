// What it is: the public API integrated by the casino's backend (authenticated with X-Api-Key).
// - POST /api/v1/events: sends an event (registration, login, deposit, withdrawal, bet, win, bonus).
// - GET /api/v1/players/:externalId/status: decision API. Before paying a withdrawal or granting a
//   bonus, the casino asks whether the player can. That way the analyst's actions have a real effect.
import { type Request, type Response, Router } from 'express'
import { rateLimit } from 'express-rate-limit'
import { z } from 'zod'
import { currentOperatorId } from '../../common/identity.js'
import { parse } from '../../common/validation.js'
import { NotFoundError } from '../../domain/errors.js'
import { PlayerPolicy } from '../../domain/PlayerPolicy.js'
import type { Database } from '../../infrastructure/database.js'
import { API_KEY_HEADER } from '../../middleware/AuthMiddleware.js'
import { IngestEventSchema, type IngestionService } from './IngestionService.js'

const StatusParams = z.object({ playerId: z.string().trim().min(1).max(100) })

export class IngestionController {
  constructor(
    private readonly ingestion: IngestionService,
    private readonly db: Database,
  ) {}

  router(): Router {
    // 6,000 requests per minute per API key (not per IP: the casino calls from few servers)
    const limiter = rateLimit({
      windowMs: 60_000,
      limit: 6_000,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: (req) => req.header(API_KEY_HEADER) ?? 'no-key',
      message: {
        status: 429,
        title: 'Demasiadas peticiones',
        detail: 'Event limit per minute exceeded.',
      },
    })
    const r = Router()
    r.use(limiter)
    r.post('/events', this.ingest)
    r.get('/players/:playerId/status', this.status)
    return r
  }

  ingest = async (req: Request, res: Response) => {
    const input = parse(IngestEventSchema, req.body)
    res.status(202).json(await this.ingestion.ingest(currentOperatorId(req), input))
  }

  status = async (req: Request, res: Response) => {
    const operatorId = currentOperatorId(req)
    const { playerId } = parse(StatusParams, req.params)
    const p = await this.db.client.player.findUnique({
      where: { operatorId_externalId: { operatorId, externalId: playerId } },
      include: { _count: { select: { alerts: { where: { status: { not: 'Closed' } } } } } },
    })
    if (!p) throw new NotFoundError('Player not found.')
    res.json({
      playerId: p.externalId,
      status: p.status,
      kycStatus: p.kycStatus,
      canPlay: PlayerPolicy.canPlay(p),
      canWithdraw: PlayerPolicy.canWithdraw(p),
      canReceiveBonus: PlayerPolicy.canReceiveBonus(p),
      riskScore: p.riskScore,
      openAlerts: p._count.alerts,
    })
  }
}
