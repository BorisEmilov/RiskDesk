-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('Admin', 'Analyst');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('Low', 'Medium', 'High', 'Critical');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('Open', 'InReview', 'Escalated', 'Closed');

-- CreateEnum
CREATE TYPE "AlertResolution" AS ENUM ('None', 'TruePositive', 'FalsePositive');

-- CreateEnum
CREATE TYPE "AlertCategory" AS ENUM ('Fraud', 'Aml', 'Compliance', 'ResponsibleGambling');

-- CreateEnum
CREATE TYPE "PlayerStatus" AS ENUM ('Active', 'Suspended', 'SelfExcluded', 'Closed');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('NotStarted', 'Requested', 'Verified', 'Rejected');

-- CreateEnum
CREATE TYPE "IdentifierType" AS ENUM ('Device', 'Ip', 'PaymentMethod', 'Email');

-- CreateEnum
CREATE TYPE "EventType" AS ENUM ('Registration', 'Login', 'Deposit', 'Withdrawal', 'Bet', 'Win', 'BonusClaim');

-- CreateEnum
CREATE TYPE "DetectorType" AS ENUM ('MultiAccount', 'BonusAbuse', 'PaymentVelocity', 'AccountTakeover', 'DepositWithdrawNoPlay', 'Structuring', 'LargeTransaction', 'SanctionsScreening', 'SelfExclusionBreach', 'LossChasing');

-- CreateEnum
CREATE TYPE "WatchlistCategory" AS ENUM ('Sanction', 'Pep');

-- CreateEnum
CREATE TYPE "AuditKind" AS ENUM ('AlertCreated', 'AlertAssigned', 'AlertStatusChanged', 'AlertCommented', 'PlayerActionApplied', 'DetectorUpdated', 'WatchlistChanged', 'UserChanged', 'ApiKeyRotated');

-- CreateTable
CREATE TABLE "operators" (
    "id" UUID NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "api_key_hash" VARCHAR(64),
    "api_key_prefix" VARCHAR(20),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "operators_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "email" VARCHAR(256) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "password_hash" VARCHAR(100) NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'Analyst',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refresh_tokens" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "replaced_by_token_hash" VARCHAR(64),

    CONSTRAINT "refresh_tokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "players" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "external_id" VARCHAR(100) NOT NULL,
    "email" VARCHAR(256),
    "full_name" VARCHAR(150),
    "country" VARCHAR(2),
    "date_of_birth" DATE,
    "status" "PlayerStatus" NOT NULL DEFAULT 'Active',
    "kyc_status" "KycStatus" NOT NULL DEFAULT 'NotStarted',
    "withdrawals_frozen" BOOLEAN NOT NULL DEFAULT false,
    "bonuses_blocked" BOOLEAN NOT NULL DEFAULT false,
    "risk_score" INTEGER NOT NULL DEFAULT 0,
    "last_login_country" VARCHAR(2),
    "last_login_at" TIMESTAMP(3),
    "registered_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "players_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "player_identifiers" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "type" "IdentifierType" NOT NULL,
    "value" VARCHAR(256) NOT NULL,
    "first_seen_at" TIMESTAMP(3) NOT NULL,
    "last_seen_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "player_identifiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "events" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "external_event_id" VARCHAR(100) NOT NULL,
    "type" "EventType" NOT NULL,
    "amount" DECIMAL(18,2),
    "currency" VARCHAR(3),
    "payment_fingerprint" VARCHAR(128),
    "ip" VARCHAR(45),
    "device_id" VARCHAR(128),
    "country" VARCHAR(2),
    "bonus_code" VARCHAR(50),
    "occurred_at" TIMESTAMP(3) NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),

    CONSTRAINT "events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "player_id" UUID NOT NULL,
    "detector" "DetectorType" NOT NULL,
    "category" "AlertCategory" NOT NULL,
    "severity" "Severity" NOT NULL,
    "title" VARCHAR(200) NOT NULL,
    "evidence" JSONB NOT NULL DEFAULT '{}',
    "risk_points" INTEGER NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'Open',
    "resolution" "AlertResolution" NOT NULL DEFAULT 'None',
    "assigned_to_id" UUID,
    "due_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3),
    "version" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "detector_settings" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "detector" "DetectorType" NOT NULL,
    "is_enabled" BOOLEAN NOT NULL DEFAULT true,
    "severity" "Severity" NOT NULL,
    "risk_points" INTEGER NOT NULL,
    "cooldown_hours" INTEGER NOT NULL,
    "parameters" JSONB NOT NULL DEFAULT '{}',

    CONSTRAINT "detector_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "watchlist" (
    "id" UUID NOT NULL,
    "operator_id" UUID NOT NULL,
    "full_name" VARCHAR(200) NOT NULL,
    "normalized_name" VARCHAR(200) NOT NULL,
    "category" "WatchlistCategory" NOT NULL,
    "source" VARCHAR(50) NOT NULL,
    "country" VARCHAR(2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "watchlist_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" SERIAL NOT NULL,
    "operator_id" UUID NOT NULL,
    "kind" "AuditKind" NOT NULL,
    "actor_user_id" UUID,
    "actor_name" VARCHAR(100) NOT NULL,
    "alert_id" UUID,
    "player_id" UUID,
    "message" VARCHAR(2000) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL,
    "previous_hash" VARCHAR(64) NOT NULL,
    "hash" VARCHAR(64) NOT NULL,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "operators_api_key_hash_key" ON "operators"("api_key_hash");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_operator_id_idx" ON "users"("operator_id");

-- CreateIndex
CREATE UNIQUE INDEX "refresh_tokens_token_hash_key" ON "refresh_tokens"("token_hash");

-- CreateIndex
CREATE INDEX "refresh_tokens_user_id_idx" ON "refresh_tokens"("user_id");

-- CreateIndex
CREATE INDEX "players_operator_id_risk_score_idx" ON "players"("operator_id", "risk_score");

-- CreateIndex
CREATE UNIQUE INDEX "players_operator_id_external_id_key" ON "players"("operator_id", "external_id");

-- CreateIndex
CREATE INDEX "player_identifiers_operator_id_value_idx" ON "player_identifiers"("operator_id", "value");

-- CreateIndex
CREATE UNIQUE INDEX "player_identifiers_player_id_type_value_key" ON "player_identifiers"("player_id", "type", "value");

-- CreateIndex
CREATE INDEX "events_player_id_type_occurred_at_idx" ON "events"("player_id", "type", "occurred_at");

-- CreateIndex
CREATE INDEX "events_processed_at_received_at_idx" ON "events"("processed_at", "received_at");

-- CreateIndex
CREATE UNIQUE INDEX "events_operator_id_external_event_id_key" ON "events"("operator_id", "external_event_id");

-- CreateIndex
CREATE INDEX "alerts_operator_id_status_created_at_idx" ON "alerts"("operator_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "alerts_player_id_detector_created_at_idx" ON "alerts"("player_id", "detector", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "detector_settings_operator_id_detector_key" ON "detector_settings"("operator_id", "detector");

-- CreateIndex
CREATE INDEX "watchlist_operator_id_idx" ON "watchlist"("operator_id");

-- CreateIndex
CREATE INDEX "audit_log_operator_id_id_idx" ON "audit_log"("operator_id", "id");

-- CreateIndex
CREATE INDEX "audit_log_alert_id_idx" ON "audit_log"("alert_id");

-- CreateIndex
CREATE INDEX "audit_log_player_id_idx" ON "audit_log"("player_id");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refresh_tokens" ADD CONSTRAINT "refresh_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "players" ADD CONSTRAINT "players_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_identifiers" ADD CONSTRAINT "player_identifiers_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "player_identifiers" ADD CONSTRAINT "player_identifiers_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "events" ADD CONSTRAINT "events_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_player_id_fkey" FOREIGN KEY ("player_id") REFERENCES "players"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "alerts" ADD CONSTRAINT "alerts_assigned_to_id_fkey" FOREIGN KEY ("assigned_to_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "detector_settings" ADD CONSTRAINT "detector_settings_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "watchlist" ADD CONSTRAINT "watchlist_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "operators"("id") ON DELETE CASCADE ON UPDATE CASCADE;
