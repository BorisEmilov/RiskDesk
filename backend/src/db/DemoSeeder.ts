import { DetectorCatalog } from '../detection/DetectorCatalog.js'
import { NameMatcher } from '../detection/NameMatcher.js'
import type { WatchlistCategory } from '../domain/enums.js'
import { ApiKeyService } from '../features/apikeys/ApiKeyService.js'
import type { PasswordService } from '../features/auth/PasswordService.js'
import type { Env } from '../config/env.js'
import type { Database } from '../infrastructure/database.js'
import type { Logger } from '../infrastructure/logger.js'

// Fictitious names
const DEMO_WATCHLIST: { fullName: string; category: WatchlistCategory; source: string }[] = [
  { fullName: 'Viktor Ivanov Drago', category: 'Sanction', source: 'Demo sanctions list' },
  { fullName: 'Juana Corrupta Pérez', category: 'Pep', source: 'Demo PEP' },
  { fullName: 'Ahmed Kalashnik Barov', category: 'Sanction', source: 'Demo sanctions list' },
]

export class DemoSeeder {
  constructor(
    private readonly db: Database,
    private readonly passwords: PasswordService,
    private readonly logger: Logger,
  ) {}

  async seed(env: Env): Promise<void> {
    const exists = await this.db.client.user.findUnique({ where: { email: env.SEED_ADMIN_EMAIL } })
    if (exists) return

    const [adminHash, analystHash] = await Promise.all([
      this.passwords.hash(env.SEED_ADMIN_PASSWORD),
      this.passwords.hash(env.SEED_ANALYST_PASSWORD),
    ])

    await this.db.inTransaction(async (tx) => {
      const op = await tx.operator.create({
        data: {
          name: 'Demo Casino',
          apiKeyHash: ApiKeyService.hash(env.SEED_API_KEY),
          apiKeyPrefix: ApiKeyService.prefix(env.SEED_API_KEY),
        },
      })
      await tx.user.createMany({
        data: [
          {
            operatorId: op.id,
            email: env.SEED_ADMIN_EMAIL,
            name: 'Elena Compliance',
            role: 'Admin',
            passwordHash: adminHash,
          },
          {
            operatorId: op.id,
            email: env.SEED_ANALYST_EMAIL,
            name: 'Marcos Analyst',
            role: 'Analyst',
            passwordHash: analystHash,
          },
        ],
      })
      await tx.detectorSetting.createMany({ data: DetectorCatalog.defaultSettings(op.id) })
      await tx.watchlistEntry.createMany({
        data: DEMO_WATCHLIST.map((w) => ({
          operatorId: op.id,
          ...w,
          normalizedName: NameMatcher.normalize(w.fullName),
        })),
      })
    })
    this.logger.info({ email: env.SEED_ADMIN_EMAIL }, 'Demo operator created')
  }
}
