// What it is: the event queue consumer and the sweep of pending events.
// Connection: reads the "casino-events" queue (BullMQ) and calls DetectionEngine.process() for each event.
//
// concurrency: 1 -> events are analyzed one by one and in order, which avoids race
// conditions between events of the same player (two simultaneous deposits don't "see" each other half-done).
// Every 30 s the sweep looks for events that have been unprocessed for more than 20 s (for example, because Redis
// went down while enqueuing or the API restarted) and enqueues them again.
import { Worker } from 'bullmq'
import type { Redis } from 'ioredis'
import type { DetectionEngine } from '../../detection/DetectionEngine.js'
import type { Database } from '../../infrastructure/database.js'
import type { Logger } from '../../infrastructure/logger.js'
import { EVENTS_QUEUE, type EventJob, type EventQueue } from './EventQueue.js'

export class EventProcessor {
  private worker: Worker<EventJob> | null = null
  private sweepTimer: NodeJS.Timeout | null = null

  constructor(
    private readonly connection: Redis,
    private readonly engine: DetectionEngine,
    private readonly queue: EventQueue,
    private readonly db: Database,
    private readonly logger: Logger,
  ) {}

  start() {
    this.worker = new Worker<EventJob>(EVENTS_QUEUE, (job) => this.engine.process(job.data.eventId), {
      connection: this.connection,
      concurrency: 1,
    })
    this.worker.on('failed', (job, err) =>
      this.logger.error(
        { err, eventId: job?.data.eventId, attempt: job?.attemptsMade },
        'Error processing the event',
      ),
    )

    void this.sweep() // initial sweep: recovers whatever was left pending before startup
    this.sweepTimer = setInterval(() => void this.sweep(), 30_000)
    this.logger.info('Event processor running')
  }

  private async sweep() {
    try {
      const cutoff = new Date(Date.now() - 20_000)
      const pending = await this.db.client.casinoEvent.findMany({
        where: { processedAt: null, receivedAt: { lt: cutoff } },
        orderBy: { receivedAt: 'asc' },
        select: { id: true },
        take: 500,
      })
      for (const e of pending) await this.queue.enqueue(e.id)
      if (pending.length > 0) this.logger.info({ count: pending.length }, 'Pending events re-enqueued')
    } catch (err) {
      this.logger.error({ err }, 'Error sweeping pending events')
    }
  }

  async stop() {
    if (this.sweepTimer) clearInterval(this.sweepTimer)
    await this.worker?.close()
  }
}
