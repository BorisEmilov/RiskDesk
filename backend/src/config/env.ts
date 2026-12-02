// What it is: the application configuration read from environment variables and validated with zod.
// Connection: container.ts loads it once at startup and hands it to the services that need it.
// If something required is missing (or invalid), the process does not start and says exactly what failed.
import { z } from 'zod'

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1')

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5080),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  RUN_WORKERS: bool.default(true),
  SEED_DEMO: bool.default(false),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is missing'),
  REDIS_URL: z.string().default('redis://localhost:6379'),

  JWT_ISSUER: z.string().default('riskdesk-api'),
  JWT_AUDIENCE: z.string().default('riskdesk'),
  JWT_SIGNING_KEY: z.string().min(32, 'JWT_SIGNING_KEY must be at least 32 characters long'),
  ACCESS_TOKEN_MINUTES: z.coerce.number().int().positive().default(15),
  REFRESH_TOKEN_DAYS: z.coerce.number().int().positive().default(7),

  SEED_ADMIN_EMAIL: z.string().default('admin@riskdesk.dev'),
  SEED_ADMIN_PASSWORD: z.string().default('Demo1234!'),
  SEED_ANALYST_EMAIL: z.string().default('analista@riskdesk.dev'),
  SEED_ANALYST_PASSWORD: z.string().default('Analista1234!'),
  SEED_API_KEY: z.string().default('rd_sk_demo000000000000000000000000000000000000000000'),
})

export type Env = z.infer<typeof EnvSchema>

export class AppConfig {
  private constructor(readonly env: Env) {}

  static load(source: NodeJS.ProcessEnv = process.env): AppConfig {
    const result = EnvSchema.safeParse(source)
    if (!result.success) {
      const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`)
      throw new Error(`Invalid configuration:\n${lines.join('\n')}`)
    }
    return new AppConfig(result.data)
  }

  get isProduction() {
    return this.env.NODE_ENV === 'production'
  }
}
