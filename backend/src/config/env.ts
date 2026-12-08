import { z } from 'zod'

const bool = z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1')

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(5280),
  CORS_ORIGIN: z.string().default('http://localhost:5273'),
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

  AI_ENABLED: bool.default(false),
  AI_BASE_URL: z.string().url().default('https://api.groq.com/openai/v1'),
  AI_API_KEY: z.string().default(''),
  AI_MODEL: z.string().default('openai/gpt-oss-120b'),
  AI_EFFORT: z.enum(['low', 'medium', 'high']).default('low'),
  AI_TRIAGES_PER_MINUTE: z.coerce.number().int().min(1).max(60).default(1),
  AI_EMBEDDING_MODEL: z.string().default('Xenova/all-MiniLM-L6-v2'),
  AI_SIMILAR_CASES: z.coerce.number().int().min(0).max(20).default(3),
  AI_KNOWLEDGE_CHUNKS: z.coerce.number().int().min(0).max(20).default(3),
  AI_PSEUDONYM_SALT: z.string().min(16).default('change-me-to-a-long-random-string'),
  MCP_OPERATOR_ID: z.string().optional(),
})

export type Env = z.infer<typeof EnvSchema>

export class AppConfig {
  private constructor(readonly env: Env) { }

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

