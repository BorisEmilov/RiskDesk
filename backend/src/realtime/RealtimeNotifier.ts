// What it is: sending real-time events to the dashboard ("alert:created", "alert:updated").
// Connection: AlertService calls the notifier; the frontend listens with socket.io-client.
//
// There are two implementations because alerts can be born in two places:
//  - SocketIoNotifier: inside the API process (it has the Socket.IO server).
//  - RedisEmitterNotifier: inside a separate worker (it has no server). It publishes to Redis and
//    the API's Redis adapter delivers it to the connected browsers.
import type { Emitter } from '@socket.io/redis-emitter'
import type { Server } from 'socket.io'
import type { Logger } from '../infrastructure/logger.js'
import type { AlertSummaryDto } from '../features/alerts/AlertMapper.js'

export const operatorRoom = (operatorId: string) => `operator:${operatorId}`

export const RealtimeEvents = {
  AlertCreated: 'alert:created',
  AlertUpdated: 'alert:updated',
} as const

export interface RealtimeNotifier {
  alertCreated(operatorId: string, alert: AlertSummaryDto): void
  alertUpdated(operatorId: string, alert: AlertSummaryDto): void
}

type Target = { to(room: string): { emit(event: string, payload: unknown): unknown } }

abstract class RoomNotifier implements RealtimeNotifier {
  constructor(private readonly logger: Logger) {}

  protected abstract target(): Target

  alertCreated(operatorId: string, alert: AlertSummaryDto) {
    this.send(operatorId, RealtimeEvents.AlertCreated, alert)
  }

  alertUpdated(operatorId: string, alert: AlertSummaryDto) {
    this.send(operatorId, RealtimeEvents.AlertUpdated, alert)
  }

  private send(operatorId: string, event: string, payload: unknown) {
    try {
      // Only users of the same operator (room "operator:<id>") receive the event
      this.target().to(operatorRoom(operatorId)).emit(event, payload)
    } catch (err) {
      // A real-time failure must never break the business operation that was already saved
      this.logger.warn({ err }, 'Could not send the real-time event')
    }
  }
}

/**
 * The container creates the services before knowing where they run (API or worker). This notifier
 * delegates to the real implementation, which server.ts or worker.ts plug in with use() at startup.
 */
export class DelegatingNotifier implements RealtimeNotifier {
  private target: RealtimeNotifier | null = null

  use(target: RealtimeNotifier) {
    this.target = target
  }

  alertCreated(operatorId: string, alert: AlertSummaryDto) {
    this.target?.alertCreated(operatorId, alert)
  }

  alertUpdated(operatorId: string, alert: AlertSummaryDto) {
    this.target?.alertUpdated(operatorId, alert)
  }
}

export class SocketIoNotifier extends RoomNotifier {
  constructor(
    private readonly io: Server,
    logger: Logger,
  ) {
    super(logger)
  }
  protected target(): Target {
    return this.io
  }
}

export class RedisEmitterNotifier extends RoomNotifier {
  constructor(
    private readonly emitter: Emitter,
    logger: Logger,
  ) {
    super(logger)
  }
  protected target(): Target {
    return this.emitter
  }
}
