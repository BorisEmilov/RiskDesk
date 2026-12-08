
import type { string } from 'zod'
import type { Database } from '../infrastructure/database.js'

export interface SimilarCase {
    id: string
    title: string
    detector: string
    resolution: string
    content: string
    similarity: string
}

export interface KnowledgeHit {
    source: string
    content: string
    similarity: string
}

const toVector = (v: readonly number[]) => `[${v.join(',')}]`;

export class VectorStore {
    constructor(private readonly db: Database) { }

    async upsertAlert(alertId: string, operatorId: string, content: string, embedding: number[]) {
        await this.db.client.$executeRaw`
            INSERT INTO alert_embeddings (alert_id, operator_id, content, embedding, updated_at)
            VALUES (${alertId}::uuid, ${operatorId}::uuid, ${content}, ${toVector(embedding)}::vector, now())
            ON CONFLICT (alert_id) DO UPDATE
            SET content = EXCLUDED.content, embedding = EXCLUDED.embedding, updated_at = now()`
    }

    similarClosedAlert(operatorId: string, embedding: number[], excludeAlertId: string, limit: number) {
        if (limit === 0) return Promise.resolve([])
        const vector = toVector(embedding)
        return this.db.client.$queryRaw<SimilarCase[]>`
            SELECT a.id, a.title, a.detector::text AS detector, a.resolution::text AS resolution,
            e.content, 1 - (e.embedding <=> ${vector}::vector) AS similarity
            FROM alert_embeddings e
            JOIN alerts a ON a.id = e.alert_id
            WHERE e.operator_id = ${operatorId}::uuid
            AND a.status = 'Closed'
            AND a.id <> ${excludeAlertId}::uuid
            ORDER BY e.embedding <=> ${vector}::vector
            LIMIT ${limit}`
    }

    searchKnowledge(embedding: number[], limit: number) {
        if (limit === 0) return Promise.resolve([])
        const vector = toVector(embedding)
        return this.db.client.$queryRaw<KnowledgeHit[]>`
                SELECT source, content, 1 - (embedding <=> ${vector}::vector) AS similarity
                FROM knowledge_chunks
                ORDER BY embedding <=> ${vector}::vector
                LIMIT ${limit}`
    }

    async replaceKnowledge(source: string, chunks: { content: string; embedding: number[] }[]) {
        await this.db.inTransaction(async (tx) => {
            await tx.$executeRaw`DELETE FROM knowledge_chunks WHERE source = ${source}`
            for (const [i, c] of chunks.entries())
                await tx.$executeRaw`
                INSERT INTO knowledge_chunks (id, source, chunk_index, content, embedding)
                VALUES (gen_random_uuid(), ${source}, ${i}, ${c.content}, ${toVector(c.embedding)}::vector)`
        });
    }
}