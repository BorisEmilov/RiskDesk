
CREATE EXTENSION IF NOT EXISTS vector;
-- CreateEnum
CREATE TYPE "AiVerdict" AS ENUM ('LikelyFraud', 'LikelyLegit', 'Uncertain');

-- AlterEnum
ALTER TYPE "AuditKind" ADD VALUE 'AiAnalysisCompleted';

-- CreateTable
CREATE TABLE "ai_analyses" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "alert_id" UUID NOT NULL,
    "verdict" "AiVerdict" NOT NULL,
    "confidence" INTEGER NOT NULL,
    "summary" TEXT NOT NULL,
    "reasons" JSONB NOT NULL DEFAULT '[]',
    "recommended_actions" JSONB NOT NULL DEFAULT '[]',
    "similar_alert_ids" JSONB NOT NULL DEFAULT '[]',
    "model" VARCHAR(60) NOT NULL,
    "input_tokens" INTEGER NOT NULL,
    "output_tokens" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_analyses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alert_embeddings" (
    "alert_id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(384) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "alert_embeddings_pkey" PRIMARY KEY ("alert_id")
);

-- CreateTable
CREATE TABLE "knowledge_chunks" (
    "id" UUID NOT NULL,
    "source" VARCHAR(200) NOT NULL,
    "chunk_index" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(384) NOT NULL,

    CONSTRAINT "knowledge_chunks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_analyses_alert_id_created_at_idx" ON "ai_analyses"("alert_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_analyses_operator_id_created_at_idx" ON "ai_analyses"("operator_id", "created_at");

-- CreateIndex
CREATE INDEX "alert_embeddings_operator_id_idx" ON "alert_embeddings"("operator_id");

-- CreateIndex
CREATE UNIQUE INDEX "knowledge_chunks_source_chunk_index_key" ON "knowledge_chunks"("source", "chunk_index");

-- AddForeignKey
ALTER TABLE "ai_analyses" ADD CONSTRAINT "ai_analyses_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alert_embeddings" ADD CONSTRAINT "alert_embeddings_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "alert_embeddings_hnsw" ON "alert_embeddings" USING hnsw ("embedding" vector_cosine_ops);
CREATE INDEX "knowledge_chunks_hnsw" ON "knowledge_chunks" USING hnsw ("embedding" vector_cosine_ops);