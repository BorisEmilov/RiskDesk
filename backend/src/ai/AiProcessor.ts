import { Worker } from 'bullmq'
import type { Redis } from 'ioredis'
import type { Logger } from '../infrastructure/logger.js'
import { AI_INDEX_QUEUE, AI_TRIAGE_QUEUE, type AiJob } from './AiQueue.js'
import type { AiService } from './AiService.js'

export class AiProcessor {
  private workers: Worker<AiJob>[] = []

  constructor(
    private readonly createConnection: () => Redis,
    private readonly ai: AiService,
    private readonly triagesPerMinute: number,
    private readonly logger: Logger,
  ) {}

  start() {
    const triage = new Worker<AiJob>(AI_TRIAGE_QUEUE, (job) => this.ai.triage(job.data.alertId), {
      connection: this.createConnection(),
      concurrency: 1,
      limiter: { max: this.triagesPerMinute, duration: 60_000 },
    })
    const index = new Worker<AiJob>(AI_INDEX_QUEUE, (job) => this.ai.index(job.data.alertId), {
      connection: this.createConnection(),
      concurrency: 2,
    })
    for (const [name, worker] of [
      ['triage', triage],
      ['index', index],
    ] as const)
      worker.on('failed', (job, err) =>
        this.logger.error({ err, alertId: job?.data.alertId, job: name }, 'AI job failed'),
      )

    this.workers = [triage, index]
    this.logger.info({ triagesPerMinute: this.triagesPerMinute }, 'AI processor running')
  }

  async stop() {
    await Promise.all(this.workers.map((w) => w.close()))
  }
}
