import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { destination, pino } from 'pino'
import { z } from 'zod'
import { CaseBuilder } from './ai/CaseBuilder.js'
import { Embedder } from './ai/Embedder.js'
import { Pseudonymizer } from './ai/Pseudonymizer.js'
import { VectorStore } from './ai/VectorStore.js'
import { AppConfig } from './config/env.js'
import { SEVERITIES } from './domain/enums.js'
import { Database } from './infrastructure/database.js'

const env = AppConfig.load().env
const operatorId = env.MCP_OPERATOR_ID
if (!operatorId) throw new Error('MCP_OPERATOR_ID is required to run the MCP server')

const logger = pino({ level: 'info' }, destination(2))
const db = new Database(env.DATABASE_URL)
const pseudo = new Pseudonymizer(env.AI_PSEUDONYM_SALT)
const cases = new CaseBuilder(db, pseudo)
const embedder = new Embedder(env.AI_EMBEDDING_MODEL)
const vectors = new VectorStore(db)

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
})
const notFound = () => ({ ...text('Alert not found for this operator.'), isError: true })

const server = new McpServer({ name: 'riskdesk', version: '1.0.0' })

server.registerTool(
  'list_open_alerts',
  {
    title: 'List open alerts',
    description: 'Open (not closed) alerts, newest first, with severity, detector and the latest AI verdict.',
    inputSchema: {
      limit: z.number().int().min(1).max(50).default(20),
      severity: z.enum(SEVERITIES).optional(),
    },
  },
  async ({ limit, severity }) => {
    const rows = await db.client.alert.findMany({
      where: { operatorId, status: { not: 'Closed' }, ...(severity ? { severity } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: {
        player: { select: { id: true, fullName: true, email: true, externalId: true } },
        aiAnalyses: { orderBy: { createdAt: 'desc' }, take: 1, select: { verdict: true, confidence: true } },
      },
    })
    return text(
      rows.map((a) => ({
        id: a.id,
        detector: a.detector,
        severity: a.severity,
        status: a.status,
        title: pseudo.scrub(a.title, [a.player.fullName, a.player.email, a.player.externalId]),
        player: pseudo.token('player', a.player.id),
        createdAt: a.createdAt,
        ai: a.aiAnalyses[0] ?? null,
      })),
    )
  },
)

server.registerTool(
  'get_alert_case',
  {
    title: 'Get alert case',
    description: 'Full pseudonymized case of an alert (evidence, player, recent events) and its latest AI analysis.',
    inputSchema: { alertId: z.string().uuid() },
  },
  async ({ alertId }) => {
    const c = await cases.build(alertId, operatorId)
    if (!c) return notFound()
    const analysis = await db.client.aiAnalysis.findFirst({
      where: { alertId, operatorId },
      orderBy: { createdAt: 'desc' },
    })
    return text(`${c.text}\n\nLatest AI analysis:\n${JSON.stringify(analysis, null, 2)}`)
  },
)

server.registerTool(
  'find_similar_cases',
  {
    title: 'Find similar closed cases',
    description: 'Closed alerts of this operator most similar to the given alert, with the analyst decision.',
    inputSchema: { alertId: z.string().uuid(), limit: z.number().int().min(1).max(10).default(5) },
  },
  async ({ alertId, limit }) => {
    const c = await cases.build(alertId, operatorId)
    if (!c) return notFound()
    const vector = await embedder.embed(c.embeddingText)
    return text(await vectors.similarClosedAlerts(operatorId, vector, alertId, limit))
  },
)

server.registerTool(
  'search_procedures',
  {
    title: 'Search procedures',
    description: 'Semantic search in the fraud/AML/compliance procedures (knowledge base).',
    inputSchema: { query: z.string().min(3), limit: z.number().int().min(1).max(10).default(4) },
  },
  async ({ query, limit }) => text(await vectors.searchKnowledge(await embedder.embed(query), limit)),
)

await server.connect(new StdioServerTransport())
logger.info({ operatorId }, 'RiskDesk MCP server running (stdio)')
