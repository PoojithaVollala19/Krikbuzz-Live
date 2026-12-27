# Krikbuzz Live — Architecture

Single-service Express application serving the REST API, the `/ws` WebSocket hub, the built React SPA (`client/dist`), and an advisory-locked ball simulator backed by PostgreSQL (Supabase).

---

## System Overview

```mermaid
flowchart TD
  Client["React SPA (client/dist) / WS Client"]
  Express["Express HTTP Server (server/index.js)"]
  WsHub["WebSocket Hub (/ws, server/ws.js)"]
  Sim["Fixed-Schedule Simulator (server/simulator.js)"]
  PG["PostgreSQL / Supabase (pg Pool + Dedicated Advisory Lock Client)"]
  Queues["Background Queues (Summaries + Non-Demo Commentary)"]
  LLM["Gemini Primary + Groq Backup (server/llm.js)"]

  Client -->|"REST /api/*"| Express
  Client <-->|"WSS /ws?matchId=demo&since=seq"| WsHub
  Express -->|"Parameterised SQL"| PG
  Sim -->|"pg_try_advisory_lock + 1-tx CTE write"| PG
  Sim -->|"Post-commit broadcastBall"| WsHub
  Sim -->|"setImmediate enqueue"| Queues
  Queues -->|"Write commentary / match_summaries"| PG
  Queues -->|"Ask/Moderation/Summary wording"| LLM
  Express -->|"Chat moderation & Ask intent"| LLM
```

---

## Data Model (`server/schema.sql`)

| Table | Key Columns & Types | Constraints & Indexes |
|---|---|---|
| `users` | `id SERIAL PK`, `email TEXT`, `password_hash TEXT`, `name TEXT`, `role TEXT ('fan' \| 'admin')`, `created_at TIMESTAMPTZ` | `UNIQUE (LOWER(email))` (`uq_users_email_lower`) |
| `matches` | `id TEXT PK` (`'demo'`), `title`, `format`, `overs_limit`, `team_home`, `team_away`, `batting_team`, `bowling_team`, `status`, `current_innings`, `loop_num`, `runs`, `wickets`, `legal_balls`, `target`, `last_seq`, `result_text`, `updated_at` | `status IN ('upcoming','live','innings_break','completed')`; `idx_matches_status` |
| `balls` | `id BIGSERIAL PK`, `match_id FK`, `seq INTEGER`, `loop_num`, `innings`, `over_num`, `ball_num`, `legal_ball_in_over`, `batsman`, `non_striker`, `bowler`, `runs_off_bat`, `extras`, `extra_type`, `total_runs`, `is_legal`, `is_four`, `is_six`, `is_wicket`, `wicket_type`, `player_out`, `commentary`, `score_runs`, `score_wickets`, `score_legal_balls` | `UNIQUE (match_id, seq)`; indexes on `(match_id, seq)`, `(match_id, loop_num)`, `(match_id, loop_num, innings, over_num)` |
| `predictions` | `id BIGSERIAL PK`, `match_id FK`, `user_id FK`, `loop_num`, `innings`, `over_num`, `bucket ('0-5' \| '6-10' \| '11+')`, `actual_runs`, `actual_bucket`, `points (0 \| 3 \| 10)`, `scored_at` | `UNIQUE (match_id, loop_num, user_id, innings, over_num)`; partial index on `WHERE points IS NULL` |
| `chat_messages` | `id BIGSERIAL PK`, `match_id FK`, `user_id FK`, `user_name`, `text (1..500)`, `created_at` | Indexes on `(match_id, created_at DESC, id DESC)` and `(user_id, created_at DESC)` |
| `match_summaries` | `id BIGSERIAL PK`, `match_id FK`, `loop_num`, `innings`, `summary_text TEXT`, `highlights JSONB`, `total_runs`, `total_wickets`, `total_overs` | `UNIQUE (match_id, loop_num, innings)` |

Demo balls older than the latest 100 loops (`loop_num <= current_loop - 100`) are pruned during loop rollover (`pruneOldBalls`), while `matches.last_seq` and `predictions` points are never deleted.

---

## Path of One Ball

1. **Leader Election (`createSimulatorLeader`):** Only the instance holding Postgres session advisory lock `918273645` on a dedicated `pg.Client` starts the simulator timer; non-holders retry every 5s. On disconnect, the simulator stops immediately until the lock is re-acquired and DB state is reloaded.
2. **Fixed-Schedule Timer (`createSimulator`):** Schedules the next tick against wall-clock targets (`BALL_INTERVAL_MS`, default `2500ms`) before awaiting Postgres so DB RTT does not drift the cadence, guards against overlapping ticks (`isTickRunning`), and warns if a gap exceeds `3000ms`.
3. **Single-Transaction Write (`stepMatch`):**
   - Locks `matches` with `FOR UPDATE OF m` and counts saved balls + fetches the latest ball for `(match_id, loop_num)`.
   - Handles loop rollover if `status === 'completed'`, or mid-loop recovery cleanly if restarting mid-innings.
   - Picks commentary synchronously (`demoCommentary.json` canonical Loop-1 lookup -> `templateCommentary`), never waiting on an LLM.
   - Executes one CTE query: `INSERT INTO balls (...)` with `seq = last_seq + 1` + `UPDATE matches SET last_seq = ...`.
4. **Post-Commit Fan-Out & Async Work (`onBallSaved`):**
   - `wsHub.broadcastBall(result)` emits `{"type":"ball","seq":...,"matchId":"demo","ball":{...},"scoreboard":{...}}` (plus `"match_reset"` when `rolledOver` is true).
   - If an over/innings finished, `setImmediate` triggers `scorePendingPredictions` and broadcasts `{"type":"leaderboard",...}` without touching `seq`.
   - If an innings ended (`innings_break` or `completed`), `summaryQueue.enqueue` builds facts and writes `match_summaries` in the background.
   - Only for non-demo matches or admin-simulated deliveries missing a saved line does `commentaryQueue` call Gemini and emit `{"type":"commentary","seq":...,"text":...}`. Scheduled `demo` deliveries never invoke the LLM.

---

## Reconnect Catch-Up (`server/ws.js`)

```mermaid
sequenceDiagram
  participant Client as WebSocket Client
  participant Hub as WS Hub (/ws)
  participant DB as PostgreSQL

  Client->>Hub: Connect /ws?matchId=demo&since=S
  Hub->>Hub: Set client.isCatchingUp = true, client.lastSentSeq = S
  Hub->>DB: SELECT balls WHERE match_id='demo' AND seq > S ORDER BY seq ASC
  Note over Hub: Any live ball broadcast while DB query runs is pushed to client.buffer
  DB-->>Hub: Ordered missed balls
  Hub-->>Client: Send missed balls (only seq > lastSentSeq)
  Hub-->>Client: Flush client.buffer deduplicated (skip seq <= lastSentSeq)
  Hub->>Hub: Clear buffer, set client.isCatchingUp = false (live stream)
```

If `since` is omitted, `client.isCatchingUp` stays `false` and the client receives only new balls going forward. Dead sockets failing a 30s ping/pong heartbeat are terminated without affecting other clients.

---

## Prediction Locking & Scoring (`server/routes/predictions.js`, `server/predictions.js`)

- **Atomic Lock Check:** `POST /api/matches/:id/predictions` opens a `withTransaction` block, locks the `matches` row (`SELECT * FROM matches WHERE id = $1 FOR UPDATE`), reads the latest ball in the current innings, and computes the **single open target** via `getNextPredictableTarget(match, latestBall)`:
  - Standard over `O < overs_limit`: only `(current_innings, O + 1)` is open.
  - Last over of Innings 1 (`O === overs_limit`) or `innings_break`: only `(innings: 2, over: 1)` of `loop_num` is open.
  - Last over of Innings 2 or `completed`: only `(innings: 1, over: 1)` of `loop_num + 1` is open.
- **Lock-on-First-Ball Race Safety:** Because `stepMatch` and `POST /predictions` both take `FOR UPDATE` on `matches`, a prediction arriving simultaneously with ball 1 of an over serializes deterministically (before ball 1 -> `201`; after ball 1 -> `409`).
- **One Pick Per Fan Per Over:** Enforced by `UNIQUE (match_id, loop_num, user_id, innings, over_num)`.
- **Idempotent Scoring:** `scorePendingPredictions` scores any completed over (`legal_count >= 6`) or ended innings where `points IS NULL`, awarding `10` (exact bucket), `3` (adjacent bucket), or `0` (including cut-short/unplayed overs), and is re-run on server startup to catch up any overs missed before a restart.

---

## AI Safety & Fallbacks (`server/llm.js`, `server/ask.js`, `server/moderation.js`, `server/summaries.js`)

- **Strict Untrusted-Data Wrapping & Intent Isolation:** User chat messages (`<chat_message>`) and Ask questions (`<question>`) are treated strictly as data; Gemini/Groq only classify Ask into an allowlisted intent (`ALLOWED_ASK_INTENTS`) and never compute numbers.
- **Demo Commentary Zero-LLM Design:** Every demo loop deterministically replays Loop 1 (`demoCommentary.json`, 238 lines) using fixed seed `2026 + 1009`; scheduled demo balls never enter `commentaryQueue`.
- **Chat Moderation Order:** Auth (`401`) -> length/match validation (`400`/`404`) -> rate limit 5 msgs/10s (`429`) -> EN/HI/TE normalized word list (`422`) -> 2s Gemini check with Groq backup (`422` if `BLOCK`; falls back to word list `ALLOW` on outage/`429`).
- **Ask & Refusals:** Fast local typo normalization (`fixCommonTypos`) and keyword classifier handle 19 match/player/meta intents offline; ambiguous queries fall back to Gemini (`429` triggers 60s cooldown) -> Groq `openai/gpt-oss-20b` backup -> `"unsupported"`. Refusals prepend `"I can't answer that from this match's data."` with a contextual reason (`prediction`, `unknown_player`, or `other`), and squad players who haven't batted/bowled yet get a direct status reply.
- **Innings Summaries (`G2`):** Code computes all statistics from stored balls; Gemini only words the recap + 3 highlights on Loop 1 of `demo`, validated by regex so any number outside pre-computed facts rejects and falls back to `buildTemplateInningsSummary`. Subsequent `demo` loops (`loop_num > 1`) reuse summaries/templates with zero LLM calls.

---

## Trade-Offs & Assumptions

- **Plain `pg` SQL over ORMs:** Keeps transaction isolation (`FOR UPDATE`), CTE writes, and advisory locks explicit and fast for low-latency ball ticks.
- **Single Advisory-Locked Simulator:** Avoids duplicate demo balls during zero-downtime Render redeploys or local testing against the same DB (`ASSUMPTIONS.md`), at the cost of requiring Redis/pub-sub if scaling WebSocket rooms across multiple active server instances.
- **In-Memory Rate Limiter & Ask Cache:** Zero extra infrastructure for single-instance deployment (`express.set('trust proxy', 1)` uses client IP behind Render's proxy), meaning counters reset on restart and are per-instance.
- **See [ASSUMPTIONS.md](ASSUMPTIONS.md):** Records decisions on strictly increasing `seq`, `loop_num` scoping, 100-loop pruning, over numbering, and simulator cadence.

---

## Scaling WebSockets Across Instances with Redis Pub/Sub (`G1` Design)

To scale WebSocket fan-out cleanly across 2+ stateless Express instances while preserving `BRIEF.md` guarantees:

1. **Keep One Database Writer (Advisory Lock):** Retain `pg_try_advisory_lock` so only the leader instance advances the match and assigns monotonic PostgreSQL `seq` numbers in `balls` / `matches`.
2. **Publish Committed Events to Redis:** After `withTransaction` commits a ball (or after `commentaryQueue`, `chat`, `scorePendingPredictions`, or `summaryQueue` commits), the writer publishes `{ type, matchId, seq, ... }` onto a Redis Pub/Sub channel `match:<matchId>`.
3. **Subscribe on Every Web Node:** Every Express/WS instance subscribes to `match:*` (or per-active-room channels) and calls its local `wsHub.broadcastToMatch(matchId, event)`, deduplicating via `client.lastSentSeq` as today.
4. **Move Shared Transient State to Redis:** Replace the in-memory sliding windows in `server/middleware/rateLimit.js` and the Ask cache in `server/ask.js` with Redis sorted sets / expiring keys so rate limits and cached answers stay consistent regardless of which instance handles a fan's HTTP request.
