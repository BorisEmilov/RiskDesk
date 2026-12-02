// What it is: the queue of casino events pending analysis (BullMQ on Redis).
// Connection: IngestionService enqueues the id after storing the event; EventProcessor consumes it.
//
// "Store first, analyze later" pattern (simplified outbox): PostgreSQL is the source of
// truth and the queue only speeds things up. If Redis fails while enqueuing, the event is already stored with
// processedAt = null and the EventProcessor sweep will pick it up.
import { Queue } from 'bullmq'
import type { Redis } from 'ioredis'
import type { Logger } from '../../infrastructure/logger.js'

export const EVENTS_QUEUE = 'casino-events'

export interface EventJob {
  eventId: string
}

/** Rejects if the promise doesn't finish in time (the original operation may complete later). */
export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`Timeout exceeded (${ms} ms)`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

export class EventQueue {
  private readonly queue: Queue<EventJob>

  constructor(
    connection: Redis,
    private readonly logger: Logger,
  ) {
    this.queue = new Queue<EventJob>(EVENTS_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 5,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: true,
        removeOnFail: 1_000, // the latest failures are kept for diagnosis
      },
    })
  }

  async enqueue(eventId: string): Promise<void> {
    try {
      // jobId = event id: enqueuing the same event twice doesn't create two jobs.
      // With Redis down, BullMQ would wait forever to reconnect: we don't keep the casino waiting
      await withTimeout(this.queue.add('process', { eventId }, { jobId: eventId }), 2_000)
    } catch (err) {
      this.logger.warn({ err, eventId }, 'Could not enqueue the event; the sweep will pick it up')
    }
  }

  async close() {
    await this.queue.close()
  }
}
