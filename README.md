# ReachInbox — Distributed Email Job Scheduler & Dashboard

A production-grade, end-to-end TypeScript email job scheduler and campaign dashboard built with **Express.js**, **MongoDB Atlas (Mongoose)**, **BullMQ + Redis 7**, **Elasticsearch 8**, **Nodemailer + Ethereal**, **Google OAuth 2.0**, **Slack OAuth 2.0**, **Bull Board**, and **React + Vite + Tailwind CSS**.

---

## Architecture & Guarantees

```text
React (Vite + Tailwind)
   │  Google OAuth 2.0 (@react-oauth/google) ──► POST /api/auth/google (JWT)
   │  Slack OAuth 2.0 (incoming-webhook)      ──► GET /api/slack/connect + /callback
   │  Schedule / Tabs / Search                ──► Express API (/api/*)
   ▼
Express API + Bull Board (/admin/queues)
   ├──► MongoDB Atlas (User, Sender, EmailJob + unique idempotencyKey)
   ├──► Redis 7 + BullMQ (Delayed Jobs, zero cron/setInterval polling)
   └──► Elasticsearch 8 (Full-text search across scheduled, sent & failed emails)
          ▲
          │
BullMQ Worker(s) (embedded or standalone `worker.ts`)
   ├──► Redis Lua Rate Limiter (`rate_limit:<senderId>:YYYY-MM-DD-HH` + per-sender pacing slot)
   │       └──► If limited: job.moveToDelayed(...) + DelayedError + Slack alert
   ├──► Atomic MongoDB Claim (findOneAndUpdate status scheduled -> processing)
   └──► Nodemailer SMTP Pool (Ethereal accounts, auto-provisioned if omitted)
```

### Non-Negotiable Engineering Constraints Met
1. **Zero Cron / Polling Loops:** No `node-cron`, `agenda`, OS `crontab`, or `setInterval` anywhere. All future deliveries use BullMQ `delay` options and dynamic rescheduling uses `job.moveToDelayed(retryAtMs, token)` + `DelayedError`.
2. **Persistence Across Restarts:**
   - Redis 7 runs with AOF (`--appendonly yes`) so BullMQ delayed jobs survive container/process restarts.
   - API and standalone worker startup call `reconcilePendingEmailJobs()` in `backend/src/services/emailRecovery.ts`. It resets interrupted `processing` jobs (without an `smtpMessageId`) to `scheduled` and re-hydrates missing BullMQ jobs at their `scheduledAt` timestamps. Already-sent Mongo records are not re-enqueued.
3. **Strict Idempotency:**
   - `EmailJob.idempotencyKey` (`${batchId}:${recipientEmail}`) has a MongoDB unique index, preventing duplicate job creation on retried requests.
   - BullMQ uses deterministic `jobId: email_<Mongo _id>` values to prevent duplicate queue entries.
   - Before invoking SMTP, the worker executes an atomic `EmailJob.findOneAndUpdate({ _id, status: 'scheduled' }, { $set: { status: 'processing' } })`. Concurrent workers cannot both claim the same scheduled document.
4. **Atomic Rate Limiting & Spacing (`services/rateLimiter.ts`):**
   - A single Redis Lua script atomically checks the per-sender UTC hourly counter (`rate_limit:<senderId>:YYYY-MM-DD-HH`) and the per-sender minimum-delay slot (`sender:next_slot:<id>`).
   - The script increments the hourly counter and decrements it if the cap is exceeded, so deferred jobs do not consume quota.
   - When a sender reaches its hourly cap, `slackService.notifySenderRateLimit()` sends a deduplicated (1 alert per sender per hour window via `SET ... EX 3700 NX`) Block Kit alert to the user's connected Slack webhook.

---

## Repository Layout

```text
├── docker-compose.yml
├── README.md
├── backend/
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example
│   └── src/
│       ├── index.ts                  # Express server, Bull Board mount, startup recovery
│       ├── worker.ts                 # Standalone BullMQ worker entrypoint
│       ├── config/                   # env (Zod), db, redis, elasticsearch
│       ├── models/                   # User, Sender, EmailJob
│       ├── queues/                   # emailQueue (+ Bull Board), emailProcessor
│       ├── services/                 # rateLimiter, smtpService, elasticsearchSync, slackService
│       ├── middleware/               # authMiddleware (JWT)
│       └── routes/                   # authRoutes, slackRoutes, senderRoutes, emailRoutes
└── frontend/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── .env.example
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── types/index.ts
        ├── api/client.ts
        ├── context/AuthContext.tsx
        ├── utils/parseLeadsFile.ts
        ├── components/
        │   ├── ui/                   # Button, Input, Modal, Badge, TableSkeleton, EmptyState, Toast
        │   ├── Header.tsx
        │   ├── ComposeModal.tsx
        │   └── EmailTable.tsx
        └── pages/
            ├── LoginPage.tsx
            └── DashboardPage.tsx
```

---

## Local Setup & Running

### 1. Start Redis 7 & Elasticsearch 8
```bash
docker compose up -d
```
Verify both containers are healthy:
```bash
docker compose ps
```

### 2. Configure Environment Variables

**Backend (`backend/.env`):**
```bash
cp backend/.env.example backend/.env
```
Fill in:
- `MONGODB_URI` — your MongoDB Atlas connection string
- `JWT_SECRET` — a strong secret (minimum 16 characters)
- `GOOGLE_CLIENT_ID` — Google OAuth 2.0 Web Client ID
- `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, and `SLACK_REDIRECT_URI` — optional, required for Slack OAuth rate-limit alerts
- `REDIS_URL` — defaults to the local Redis service from Docker Compose
- `WORKER_CONCURRENCY`, `MIN_DELAY_BETWEEN_EMAILS_MS`, and `MAX_EMAILS_PER_HOUR_PER_SENDER` — tune worker capacity and sender limits
- Leave `ETHEREAL_USER` / `ETHEREAL_PASS` blank to auto-provision a fresh Ethereal SMTP account on startup.

**Frontend (`frontend/.env`):**
```bash
cp frontend/.env.example frontend/.env
```
Fill in:
- `VITE_GOOGLE_CLIENT_ID` — same Google OAuth 2.0 Web Client ID as the backend.

### 3. Install Dependencies & Run

**Backend (API + embedded worker):**
```bash
cd backend
npm install
npm run dev
```
*(Optional)* Run additional standalone worker processes in separate terminals:
```bash
cd backend
npm run dev:worker
```

**Frontend:**
```bash
cd frontend
npm install
npm run dev
```

### 4. Access Points
- **Frontend Dashboard:** http://localhost:5173
- **Backend API Health:** http://localhost:4000/health
- **Bull Board Queue UI:** http://localhost:4000/admin/queues
- **Elasticsearch 8:** http://localhost:9200

## Delay and Rate Limiting

The default minimum gap between emails from one sender is **2,000 ms**. This spaces SMTP submissions and protects sender reputation and test SMTP services from bursts. A campaign can request a longer gap; the backend enforces at least the configured `MIN_DELAY_BETWEEN_EMAILS_MS` value. BullMQ delayed jobs release work at scheduled times, and `job.moveToDelayed(...)` applies additional pacing or hourly deferrals without a polling loop.

Hourly usage is shared across API and worker processes through Redis. A Lua script reserves the sender's UTC hour counter and next pacing slot atomically, keyed by `rate_limit:<senderId>:YYYY-MM-DD-HH`. When the cap is reached, the counter reservation is rolled back and the job is moved to the next hour window. A Redis `SET NX` lock deduplicates Slack alerts for each sender/hour.

## Handling 1,000+ Scheduled Emails

Scheduling persists recipients with MongoDB bulk upserts and enqueues the delayed jobs with BullMQ `addBulk`, each with a deterministic ID. BullMQ stores delayed work in Redis, so large campaigns do not require one in-memory timer per email; Redis AOF and startup reconciliation restore work after process restarts. `WORKER_CONCURRENCY` controls how many jobs workers can evaluate at once, while the shared Redis pacing slot serializes sends from the same sender. Add worker processes to increase throughput across senders; the atomic MongoDB claim prevents two workers from dispatching the same scheduled document. The per-sender hourly cap and minimum delay intentionally limit actual SMTP throughput, so a campaign of 1,000 recipients may span multiple hours when it exceeds those limits.

For larger workloads, keep Redis and MongoDB available, monitor `/admin/queues`, and scale worker processes horizontally rather than raising sender limits beyond the SMTP provider's allowance. Elasticsearch indexing is best-effort; MongoDB remains authoritative and search falls back to it when Elasticsearch is unavailable.

---

## API Endpoints

| Method | Path | Auth | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/google` | Public | Verify Google ID token and issue JWT |
| `GET` | `/api/auth/me` | JWT | Current user profile & Slack status |
| `GET` | `/api/slack/connect` | JWT | Generate Slack OAuth authorization URL |
| `GET` | `/api/slack/callback` | Public | Exchange Slack OAuth code & persist webhook |
| `DELETE` | `/api/slack/disconnect` | JWT | Remove Slack integration |
| `GET` | `/api/senders` | JWT | List SMTP senders with live Redis hourly usage |
| `POST` | `/api/senders` | JWT | Provision a new Ethereal test SMTP sender |
| `POST` | `/api/emails/schedule` | JWT | Schedule batch of emails into MongoDB, BullMQ & ES |
| `GET` | `/api/emails/scheduled` | JWT | Paginated scheduled/processing jobs + stats |
| `GET` | `/api/emails/sent` | JWT | Paginated sent/failed jobs + stats |
| `GET` | `/api/emails/search` | JWT | Elasticsearch 8 full-text search across emails |

---

## Type-Checking & Production Build

```bash
cd backend && npm run typecheck && npm run build
cd ../frontend && npm run typecheck && npm run build
```
