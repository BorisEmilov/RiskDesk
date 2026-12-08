import { Queue } from 'bullmq'
import type { Redis } from 'ioredis'
import type { Logger } from '../../infrastructure/logger.js'

export const EVENTS_QUEUE = 'casino-events'

export interface EventJob {
  eventId: string
}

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
        removeOnFail: 1_000,
      },
    })
  }

  async enqueue(eventId: string): Promise<void> {
    try {
      // Don't keep the casino waiting if Redis is down; the sweep re-enqueues the event
      await withTimeout(this.queue.add('process', { eventId }, { jobId: eventId }), 2_000)
    } catch (err) {
      this.logger.warn({ err, eventId }, 'Could not enqueue the event; the sweep will pick it up')
    }
  }

  async close() {
    await this.queue.close()
  }
}
