import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { AppConfig } from '../config/env.js'
import { Database } from '../infrastructure/database.js'
import { CaseBuilder } from './CaseBuilder.js'
import { Embedder } from './Embedder.js'
import { Pseudonymizer } from './Pseudonymizer.js'
import { VectorStore } from './VectorStore.js'

const MAX_CHUNK = 1_200

function chunk(markdown: string): string[] {
  const sections = markdown
    .split(/\n(?=#{1,3} )/)
    .map((s) => s.trim())
    .filter(Boolean)
  const chunks: string[] = []
  for (const section of sections) {
    if (section.length <= MAX_CHUNK) {
      chunks.push(section)
      continue
    }
    let current = ''
    for (const paragraph of section.split(/\n{2,}/)) {
      if (current && current.length + paragraph.length > MAX_CHUNK) {
        chunks.push(current)
        current = ''
      }
      current = current ? `${current}\n\n${paragraph}` : paragraph
    }
    if (current) chunks.push(current)
  }
  return chunks
}

const env = AppConfig.load().env
const db = new Database(env.DATABASE_URL)
const embedder = new Embedder(env.AI_EMBEDDING_MODEL)
const vectors = new VectorStore(db)
const cases = new CaseBuilder(db, new Pseudonymizer(env.AI_PSEUDONYM_SALT))

const dir = path.resolve('knowledge')
for (const file of (await readdir(dir)).filter((f) => f.endsWith('.md'))) {
  const parts = chunk(await readFile(path.join(dir, file), 'utf8'))
  const items = []
  for (const content of parts) items.push({ content, embedding: await embedder.embed(content) })
  await vectors.replaceKnowledge(file, items)
  console.log(`${file}: ${items.length} chunks indexed`)
}

const closed = await db.client.alert.findMany({ where: { status: 'Closed' }, select: { id: true } })
for (const { id } of closed) {
  const c = await cases.build(id)
  if (c) await vectors.upsertAlert(c.alertId, c.operatorId, c.embeddingText, await embedder.embed(c.embeddingText))
}
console.log(`${closed.length} closed alerts indexed`)
await db.disconnect()
