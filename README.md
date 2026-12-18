# RiskDesk

Fraud, AML and compliance monitoring for online casinos.

The casino sends its player events (registrations, logins, deposits, withdrawals, bets, bonus claims) to RiskDesk over a REST API. Every event is stored and then analyzed in the background by a set of rule detectors. Suspicious activity becomes an alert that the compliance team investigates from a real-time dashboard. Every action is recorded in a tamper-evident audit log.

## Features

- **Event ingestion API**: idempotent by event id, authenticated with a per-casino API key and rate limited.
- **Ten rule detectors**:

  | Category | Detectors |
  |---|---|
  | Fraud | multi-account, bonus abuse, payment method velocity, account takeover |
  | AML | deposit and withdrawal without play, structuring, large transactions |
  | Compliance | sanctions/PEP screening, self-exclusion breach |
  | Responsible gambling | loss chasing |

  Each casino can configure every detector: whether it is on, its severity, risk points, cooldown and thresholds.
- **Account linking**: players who share a device, payment method or email are linked to each other.
- **Alert desk**:
  - states Open → InReview → Escalated → Closed, with an SLA per severity;
  - assignment, comments and bulk actions, plus CSV export;
  - four-eyes rule: only an admin can close an escalated alert;
  - optimistic concurrency, so two analysts can't overwrite each other's changes.
- **Player risk score**: 0–100, computed from the last 90 days of alerts. False positives stop counting as soon as they are closed.
- **Decision API**: the casino asks whether a player can withdraw or receive a bonus before it pays out.
- **Hash-chained audit log**: each entry includes the hash of the previous one, and the chain can be verified at any time.
- **Real time**: new and updated alerts are pushed to the dashboard over Socket.IO.
- **Multi-tenant**: every query is scoped to the casino (operator).
- **AI-assisted triage** (optional, `AI_ENABLED=true`): every new alert is embedded locally, similar closed cases and procedure excerpts are retrieved with pgvector (RAG), and an LLM (Groq by default) returns a structured recommendation. Player data is pseudonymized first and a human always decides.
- **MCP server**: read-only, pseudonymized access to one operator's alerts for an MCP client (`npm run mcp`).

## Tech stack

| | |
|---|---|
| Backend | Node.js 22, TypeScript, Express 5, Prisma 6, BullMQ, Socket.IO, zod, pino |
| Data | PostgreSQL 17 + pgvector, Redis 7 |
| Frontend | React 19, Vite, Redux Toolkit, React Router |
| Auth | JWT access tokens and rotating refresh tokens in an HttpOnly cookie (dashboard); API keys (casinos) |

## How it works

```
Casino ──POST /api/v1/events──► API ──► PostgreSQL (event stored, processedAt = null)
                                  │
                                  └──► BullMQ queue ──► worker ──► detectors
                                                                     │
                                       no finding ◄──────────────────┤
                                       (event marked as processed)   │
                                                                     ▼
                                                   alert + risk score + audit entry
                                                                     │
                                                                     ▼
                                                          Socket.IO ──► dashboard
```

PostgreSQL is the source of truth and the queue only speeds things up. If Redis is unavailable when an event arrives, a periodic sweep re-enqueues any unprocessed events. Events are processed one at a time, so two events from the same player never race each other.

## Project structure

```
backend/
  prisma/              schema and migrations
  src/
    ai/                AI-assisted triage (pgvector, embeddings, LLM)
    common/            identity, validation helpers
    config/            environment validation
    db/                demo seeder
    detection/         detection engine, detectors, account linking
    domain/            enums, errors, alert workflow, player policy, audit hasher
    features/          auth, apikeys, ingestion, alerts, audit (controllers + services)
    infrastructure/    database, redis, logger
    middleware/        authentication, error handling
    realtime/          Socket.IO gateway and notifiers
    container.ts       composition root
    server.ts          API entry point
    worker.ts          standalone worker entry point
frontend/              React dashboard
docker-compose.yml     PostgreSQL (pgvector) and Redis
```

## Getting started

Requirements: Node.js 22+ and Docker.

```bash
# 1. Start PostgreSQL and Redis
docker compose up -d

# 2. Backend
cd backend
cp .env.example .env
npm install
npx prisma migrate deploy
npm run dev                 # API on http://localhost:5280

# 3. Frontend (in another terminal)
cd frontend
npm install
npm run dev                 # dashboard on http://localhost:5273
```

With `SEED_DEMO=true` (the default in `.env.example`), the first start creates a demo casino with these credentials:

| Role | Email | Password |
|---|---|---|
| Admin | `admin@riskdesk.dev` | `Demo1234!` |
| Analyst | `analista@riskdesk.dev` | `Analista1234!` |

The demo API key is the `SEED_API_KEY` value in `.env.example`.

### Local ports

| Service | Port |
|---|---|
| API | 5280 |
| Dashboard | 5273 |
| PostgreSQL | 5436 |
| Redis | 6383 |

## Sending an event

```bash
curl -X POST http://localhost:5280/api/v1/events \
  -H "Content-Type: application/json" \
  -H "X-Api-Key: <your API key>" \
  -d '{
    "eventId": "dep-1001",
    "playerId": "player-42",
    "type": "Deposit",
    "amount": 2500,
    "currency": "EUR",
    "paymentFingerprint": "card-7f3a",
    "deviceId": "dev-9c1e",
    "ip": "81.20.10.5",
    "country": "ES",
    "profile": { "email": "player42@example.com", "fullName": "Jane Example" }
  }'
```

The response is `202 Accepted`. Sending the same `eventId` again returns `{ "duplicate": true }` and changes nothing.

This deposit is over the default 2,000 EUR threshold, so it raises a **Large transaction** alert.

## API overview

| Method | Path | Auth | Description |
|---|---|---|---|
| POST | `/api/v1/events` | API key | Ingest a casino event |
| GET | `/api/v1/players/:playerId/status` | API key | Can the player withdraw or receive bonuses? |
| POST | `/api/auth/register` | none | Create a casino, its first admin and its API key |
| POST | `/api/auth/login` | none | Log in (sets the refresh cookie) |
| POST | `/api/auth/refresh` | cookie | Rotate the refresh token |
| POST | `/api/auth/logout` | cookie | Log out |
| GET | `/api/alerts` | JWT | List alerts (filters, pagination) |
| GET | `/api/alerts/export` | JWT | Export alerts as CSV |
| GET | `/api/alerts/:id` | JWT | Alert detail with player and timeline |
| POST | `/api/alerts/:id/assign` | JWT | Assign an alert |
| POST | `/api/alerts/:id/status` | JWT | Change status / close with a resolution |
| POST | `/api/alerts/:id/comments` | JWT | Add a comment |
| POST | `/api/alerts/bulk` | JWT | Bulk assign to me, escalate or close |
| GET | `/api/audit` | JWT | Audit log |
| GET | `/api/audit/verify` | JWT | Verify the integrity of the hash chain |
| GET | `/api/ai/alerts/:id/analysis` | JWT | Latest AI analysis of an alert |
| POST | `/api/ai/alerts/:id/analysis` | JWT | Queue a new AI analysis |

Errors are returned as `application/problem+json` (RFC 9457).

## Scripts (backend)

| Script | Description |
|---|---|
| `npm run dev` | API with hot reload (also runs the workers when `RUN_WORKERS=true`) |
| `npm run worker` | Workers only, as a separate process |
| `npm run build` / `npm start` | Compile and run the production build |
| `npm run typecheck` | Type-check without emitting |
| `npm run db:migrate` | Create and apply a migration (development) |
| `npm run db:deploy` | Apply pending migrations |
| `npm run db:seed` | Create the demo data |
| `npm run ai:index` | Index `knowledge/*.md` and the closed alerts into pgvector |
| `npm run mcp` | Start the MCP server (stdio), needs `MCP_OPERATOR_ID` |

## Production notes

- Run the API with `RUN_WORKERS=false`, so it can scale to several instances.
- Run `npm run start:worker` as a single separate replica.
- Alerts created by the worker reach the browsers through the Socket.IO Redis adapter.
- Set a strong `JWT_SIGNING_KEY` and `NODE_ENV=production` (this enables secure cookies).
