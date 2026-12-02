// What it is: the dashboard Socket.IO server. It authenticates each connection with the JWT and puts it
// in its operator's room. With the Redis adapter, an event emitted in any instance (or from
// a worker with RedisEmitterNotifier) reaches every connected browser.
// Connection: server.ts creates it on top of the HTTP server; the frontend connects at /socket.io.
import type { Server as HttpServer } from 'node:http'
import { createAdapter } from '@socket.io/redis-adapter'
import { Server } from 'socket.io'
import type { AuthUser } from '../common/identity.js'
import type { TokenService } from '../features/auth/TokenService.js'
import type { Logger } from '../infrastructure/logger.js'
import type { RedisConnections } from '../infrastructure/redis.js'
import { operatorRoom } from './RealtimeNotifier.js'

export class RealtimeGateway {
  readonly io: Server

  constructor(
    httpServer: HttpServer,
    tokens: TokenService,
    redis: RedisConnections,
    corsOrigin: string,
    logger: Logger,
  ) {
    this.io = new Server(httpServer, {
      path: '/socket.io',
      cors: { origin: corsOrigin, credentials: true },
      adapter: createAdapter(redis.create(), redis.create()),
    })

    // Connection middleware: the client sends the token in "auth" (not in the URL, which ends up in logs)
    this.io.use((socket, next) => {
      try {
        const token: unknown = socket.handshake.auth?.token
        if (typeof token !== 'string' || token.length === 0) throw new Error('Missing token')
        socket.data.user = tokens.verifyAccessToken(token)
        next()
      } catch {
        next(new Error('Unauthorized'))
      }
    })

    this.io.on('connection', (socket) => {
      const user = socket.data.user as AuthUser
      void socket.join(operatorRoom(user.operatorId))
      logger.debug({ userId: user.id }, 'Dashboard connected in real time')
    })
  }

  async close() {
    await this.io.close()
  }
}
