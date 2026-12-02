// What it is: PostgreSQL access with Prisma and a helper to run work inside a transaction.
// Connection: every stateful service receives this class. AuditService requires being given
// a transaction client (Tx), so the audit entry and the change it describes are stored together.
import { Prisma, PrismaClient } from '@prisma/client'

/** Client inside an interactive transaction. */
export type Tx = Prisma.TransactionClient
/** Either of the two: the regular client or a transaction client. */
export type Db = PrismaClient | Tx

export class Database {
  readonly client: PrismaClient

  constructor(url: string) {
    this.client = new PrismaClient({ datasourceUrl: url })
  }

  /**
   * Opens a transaction, runs the work and commits. If the work throws an exception,
   * PostgreSQL rolls everything back: the change, the risk recomputation and the audit entry.
   */
  inTransaction<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return this.client.$transaction(work, { maxWait: 5_000, timeout: 15_000 })
  }

  async disconnect() {
    await this.client.$disconnect()
  }
}

/** Is it a unique index violation (P2002)? Useful for idempotency and duplicate emails. */
export function isUniqueViolation(err: unknown): boolean {
  return err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002'
}

/** Prisma Decimal (or null) to number. Domain amounts fit comfortably in a double. */
export function toNumber(value: Prisma.Decimal | number | null | undefined): number {
  if (value === null || value === undefined) return 0
  return typeof value === 'number' ? value : value.toNumber()
}
