import type { Prisma } from '@prisma/client'
import { Actor } from '../common/identity.js'
import type { AlertService } from '../features/alerts/AlertService.js'
import type { AuditService } from '../features/audit/AuditService.js'
import type { Database } from '../infrastructure/database.js'
import type { Logger } from '../infrastructure/logger.js'
import type { CaseBuilder } from './CaseBuilder.js'
import type { Embedder } from './Embedder.js'
import type { LlmTriage } from './LlmTriage.js'
import type { VectorStore } from './VectorStore.js'

export interface AiOptions {
  similarCases: number
  knowledgeChunks: number
}

export class AiService {
  constructor(
    private readonly db: Database,
    private readonly cases: CaseBuilder,
    private readonly embedder: Embedder,
    private readonly vectors: VectorStore,
    private readonly llm: LlmTriage,
    private readonly audit: AuditService,
    private readonly alerts: AlertService,
    private readonly options: AiOptions,
    private readonly logger: Logger,
  ) {}

  async triage(alertId: string): Promise<void> {
    const c = await this.cases.build(alertId)
    if (!c) return

    const vector = await this.embedder.embed(c.embeddingText)
    await this.vectors.upsertAlert(c.alertId, c.operatorId, c.embeddingText, vector)

    const [similar, procedures] = await Promise.all([
      this.vectors.similarClosedAlerts(c.operatorId, vector, c.alertId, this.options.similarCases),
      this.vectors.searchKnowledge(vector, this.options.knowledgeChunks),
    ])
    const out = await this.llm.analyze({ caseText: c.text, similar, procedures })
    const r = out.result
    const knownIds = new Set(similar.map((s) => s.id))
    const similarIds = r.similarCasesUsed.filter((id) => knownIds.has(id))

    await this.db.inTransaction(async (tx) => {
      await tx.aiAnalysis.create({
        data: {
          operatorId: c.operatorId,
          alertId: c.alertId,
          verdict: r.verdict,
          confidence: r.confidence,
          summary: r.summary,
          reasons: r.reasons as Prisma.InputJsonArray,
          recommendedActions: r.recommendedActions as Prisma.InputJsonArray,
          similarAlertIds: similarIds as Prisma.InputJsonArray,
          model: out.model,
          inputTokens: out.inputTokens,
          outputTokens: out.outputTokens,
        },
      })
      await this.audit.append(tx, {
        operatorId: c.operatorId,
        kind: 'AiAnalysisCompleted',
        actor: Actor.ai,
        message: `AI recommendation: ${r.verdict} (${r.confidence}%). ${r.summary}`,
        alertId: c.alertId,
        playerId: c.playerId,
      })
    })

    this.logger.info({ alertId, verdict: r.verdict, confidence: r.confidence }, 'AI analysis completed')
    await this.alerts.notifyUpdated(c.operatorId, c.alertId)
  }

  async index(alertId: string): Promise<void> {
    const c = await this.cases.build(alertId)
    if (!c) return
    const vector = await this.embedder.embed(c.embeddingText)
    await this.vectors.upsertAlert(c.alertId, c.operatorId, c.embeddingText, vector)
  }
}
