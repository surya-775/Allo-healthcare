

# Allo — Inventory Reservation Platform

A Next.js application for race-condition-safe inventory reservation across multiple warehouses.

## Live Demo

>https://allo-healthcare-gqu197aad-surya-775s-projects.vercel.app/

---

## Running Locally

### Prerequisites
- Node.js 18+
- A hosted Postgres instance (Supabase, Neon, or Railway — all have free tiers)
- An Upstash Redis instance (free tier works)

### Setup

```bash
git clone https://github.com/you/allo-inventory
cd allo-inventory
npm install
```

Copy `.env.example` to `.env.local` and fill in your credentials:

```bash
cp .env.example .env.local
# edit .env.local with your DATABASE_URL, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN
```

Run migrations and seed:

```bash
npm run db:generate   # generate Prisma client
npm run db:push       # push schema to your DB (dev shortcut, no migration files)
npm run db:seed       # populate with 5 products, 3 warehouses, 12 inventory records
```

Start the dev server:

```bash
npm run dev
# → http://localhost:3000
```

---

## Architecture

```
Next.js App Router (Vercel)
      │
      ├── /app/page.tsx              — Product listing
      ├── /app/reservation/[id]/     — Checkout / reservation page
      │
      ├── /app/api/products/         — GET  list products + available stock
      ├── /app/api/warehouses/       — GET  list warehouses
      ├── /app/api/reservations/     — POST create reservation
      ├── /app/api/reservations/[id]/confirm  — POST confirm (payment succeeded)
      ├── /app/api/reservations/[id]/release  — POST release (cancelled)
      └── /app/api/cron/release-expired       — GET  cleanup cron
      │
      ├── lib/reservation.ts         — All reservation business logic
      ├── lib/redis.ts               — Redis client + lock helpers
      ├── lib/prisma.ts              — Prisma singleton
      └── lib/schemas.ts             — Zod validation schemas
      │
      ├── Supabase / Neon (Postgres) — Source of truth for stock and reservations
      └── Upstash Redis              — Distributed locking + idempotency cache
```

---

## Concurrency Strategy

This is the critical part of the exercise.

**The problem:** If two users simultaneously try to reserve the last unit of a SKU, a naive implementation will read `available = 1` for both, decide both can proceed, and oversell.

**The solution:** Redis distributed lock + Postgres transaction.

```
Request A                        Request B
──────────────────────────────────────────────────────
acquireLock("lock:inv:P:W")  →  OK
                                 acquireLock("lock:inv:P:W")  →  FAIL (lock held)
                                 ↳ return 409 immediately
BEGIN TRANSACTION
  SELECT inventory WHERE pid=P AND wid=W
  available = total - reserved → 1
  UPDATE reservedUnits += 1
  INSERT reservation
COMMIT
releaseLock("lock:inv:P:W")
```

**Lock implementation:**
- Redis `SET key token NX PX 10000` — atomic set-if-not-exists with 10s TTL
- Token is a UUID per request; release uses a Lua script to compare-and-delete, preventing a slow request from releasing another request's lock
- Lock key scoped to `productId:warehouseId` — parallel reservations for *different* SKUs don't block each other

**Why not just use `SELECT FOR UPDATE`?**  
Row-level locking inside a Postgres transaction is also safe, but only works when requests hit the same Postgres primary. With Prisma's connection pool and PgBouncer in transaction mode, a Redis lock gives explicit, observable serialization. In practice both approaches work; Redis lock is more explicit about what's being serialized.

---

## Expiry Mechanism

Reservations expire 10 minutes after creation (`expiresAt` field on the record).

**In production:** A Vercel Cron job runs every minute, hitting `GET /api/cron/release-expired`. It finds all `PENDING` reservations where `expiresAt < now()`, decrements `reservedUnits`, and marks them `RELEASED`. This releases inventory back to the pool within ~1 minute of expiry.

**Lazy cleanup on read:** The `/confirm` endpoint also checks expiry at confirmation time and releases the hold if it finds an expired-but-unprocessed reservation. This means even without the cron, stock eventually returns — just with up to a 10 minute delay per orphaned hold.

**Cron secret:** The cron endpoint validates a `CRON_SECRET` env var in production to prevent unauthorized calls.

**Trade-off noted:** The cron approach introduces up to 1 minute of latency between a reservation expiring and its stock becoming visible again. In a higher-stakes production system I would use a queue-based worker (BullMQ, Temporal, or Inngest) with per-reservation scheduled jobs, giving sub-second precision on expiry. For this exercise the cron is sufficient and much simpler to operate.

---

## Idempotency (Bonus)

The `POST /api/reservations` endpoint supports an `Idempotency-Key` header.

**How it works:**
1. Client sends `Idempotency-Key: <uuid>` with the request
2. Before doing any work, we check Redis for key `idem:<key>`
3. If found, return the cached response immediately (no side effects)
4. If not found, run the full reservation logic
5. On success, store the result in Redis with TTL = reservation window + 5 min buffer

**Guarantees:**
- Retried requests with the same key return the identical response
- The inventory is only modified once regardless of retries
- Keys expire from Redis after the hold window closes (no unbounded storage)

**Not implemented:** Request fingerprinting (ensuring the body hasn't changed between retries with the same key). A production system would hash the request body and return 422 if a different body is sent with an existing key.

---

## Trade-offs & What I'd Do Differently

| Decision | What I did | Production alternative |
|----------|-----------|----------------------|
| Expiry cleanup | Vercel Cron (1-min granularity) | BullMQ / Inngest scheduled jobs (per-reservation, sub-second) |
| Locking | Redis SET NX | Same — this is idiomatic |
| Polling | Client polls on countdown tick | WebSocket / SSE for real-time stock updates across sessions |
| Auth | None (out of scope) | JWT / session with user-scoped reservations |
| Quantity | Hardcoded to 1 in UI | Quantity selector with per-SKU max |
| Error retry | Manual | Exponential backoff + idempotency key on retry |
| DB migrations | `db push` (dev) | `prisma migrate deploy` with tracked migration files |

---

## API Reference

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/products` | Products with available stock per warehouse |
| GET | `/api/warehouses` | All warehouses |
| POST | `/api/reservations` | Reserve units. Returns 409 if insufficient stock |
| POST | `/api/reservations/:id/confirm` | Confirm purchase. Returns 410 if expired |
| POST | `/api/reservations/:id/release` | Release hold early |
| GET | `/api/cron/release-expired` | Cron: release expired reservations |

**Headers:**
- `Idempotency-Key: <string>` on `POST /api/reservations` — enables safe retries
