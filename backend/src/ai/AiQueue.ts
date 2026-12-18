import { Queue } from 'bullmq'
import type { Redis } from 'ioredis'
import { withTimeout } from '../features/ingestion/EventQueue.js'
import type { Logger } from '../infrastructure/logger.js'

export const AI_TRIAGE_QUEUE = 'ai-triage'
export const AI_INDEX_QUEUE = 'ai-index'

export interface AiJob {
  alertId: string
}

export class AiQueue {
  private readonly triage: Queue<AiJob>
  private readonly index: Queue<AiJob>

  constructor(
    connection: Redis,
    private readonly logger: Logger,
  ) {
    this.triage = new Queue<AiJob>(AI_TRIAGE_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 5, 
        backoff: { type: 'exponential', delay: 30_000 },
        removeOnComplete: true,
        removeOnFail: 500,
      },
    })
    this.index = new Queue<AiJob>(AI_INDEX_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5_000 },
        removeOnComplete: true,
        removeOnFail: 500,
      },
    })
  }

  requestTriage(alertId: string) {
    return this.add(this.triage, 'triage', alertId)
  }

  requestIndex(alertId: string) {
    return this.add(this.index, 'index', alertId)
  }

  private async add(queue: Queue<AiJob>, name: string, alertId: string) {
    try {
      await withTimeout(queue.add(name, { alertId }), 2_000)
    } catch (err) {
      this.logger.warn({ err, alertId, job: name }, 'Could not enqueue the AI job')
    }
  }

  async close() {
    await Promise.all([this.triage.close(), this.index.close()])
  }
}
