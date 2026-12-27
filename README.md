# Krikbuzz Live

Real-time cricket match centre built for live ball-by-ball streaming, over predictions, fan chat moderation, AI commentary, data-grounded match Q&A ("Ask Match"), and innings recaps from a single Express + React service backed by PostgreSQL.

- **Live Deployment:** https://krikbuzz-live-x0bv.onrender.com/

---

## Stack

- **Backend:** Node.js (`24.x`), Express, `ws` WebSockets, PostgreSQL via `pg` (parameterised SQL, no ORM)
- **Frontend:** React 18, Vite 6, plain CSS (`Night Stadium` dark theme & `Daylight Arena` light theme)
- **AI:** Google Gemini (`gemini-3.5-flash-lite` default) with Groq (`openai/gpt-oss-20b`) backup for Ask and chat moderation

---

## Local Setup

1. **Install dependencies and build the client:**
   ```bash
   npm install
   npm run build
   ```
   (`npm run build` installs `client/` dependencies including devDependencies and builds `client/dist`.)

2. **Create `.env` from `.env.example`:**
   Fill in your local values in `.env` (never commit `.env` — it is listed in `.gitignore`).

3. **Initialize the database schema and seed test users:**
   ```bash
   npm run db:init
   npm run db:seed
   ```
   `db:init` applies [server/schema.sql](server/schema.sql) and ensures the `demo` match (`India vs Australia`) exists. `db:seed` upserts the test fan and admin accounts defined in `.env`.

4. **Start the app:**
   ```bash
   npm start
   ```
   For active frontend development alongside the API server:
   ```bash
   npm run dev
   npm run dev:client
   ```

---

## Environment Variables (`.env.example`)

| Name | Purpose |
|---|---|
| `PORT` | HTTP/WebSocket port (defaults to `3000`, bound on `0.0.0.0`) |
| `DATABASE_URL` | PostgreSQL / Supabase connection string (required at startup) |
| `PGSSL` | Set `true` to enable TLS for Postgres (`rejectUnauthorized: false`) |
| `ENABLE_SIMULATOR` | Set `false` to disable acquiring the background simulator lock locally |
| `DEMO_OVERS` | Overs per innings for the demo match (default `20`) |
| `BALL_INTERVAL_MS` | Fixed-schedule delivery interval in ms (default `2500`) |
| `JWT_SECRET` | Secret for signing 7-day JWT Bearer tokens (required at startup) |
| `FAN_EMAIL` | Seeded fan email used by `npm run db:seed` |
| `FAN_PASSWORD` | Seeded fan password (`>= 8` chars) used by `npm run db:seed` |
| `ADMIN_EMAIL` | Seeded admin email used by `npm run db:seed` |
| `ADMIN_PASSWORD` | Seeded admin password (`>= 8` chars) used by `npm run db:seed` |
| `GEMINI_API_KEY` | Google Gemini API key (optional; falls back cleanly when omitted) |
| `GEMINI_MODEL` | Gemini model ID (default `gemini-3.5-flash-lite`) |
| `GROQ_API_KEY` | Groq API key used as backup for Ask and chat moderation (`openai/gpt-oss-20b`) |

---

## Seeded Test Logins

Seeded via `npm run db:seed` using `.env`:

- **Fan account:** `fan@krikbuzz.test` (role: `fan`, password from `FAN_PASSWORD` in `.env`)
- **Admin account:** `admin@krikbuzz.test` (role: `admin`, password from `ADMIN_PASSWORD` in `.env`)

*(Public signup via `POST /api/auth/signup` always assigns role `fan` even if the request body includes `role: "admin"`.)*

---

## API & WebSocket Endpoints

| Method & Path | Auth | Purpose & Response |
|---|---|---|
| `GET /api/health` | Public | `{"status":"ok"}` after checking Postgres connectivity (`500` if DB down) |
| `POST /api/auth/signup` | Public | Creates `fan` user; returns `201 {"token","user"}` (`400` invalid, `409` duplicate, `429` rate limit) |
| `POST /api/auth/login` | Public | Authenticates user; returns `200 {"token","user"}` (`401` bad login, `429` rate limit) |
| `GET /api/matches` | Public | Returns `{"matches":[...]}` with live score, overs, run rate, batters, bowler, and `nextOver` |
| `GET /api/matches/:id/balls?since=<seq>` | Public | Returns `{"balls":[...]}` ordered ascending where `seq > since` (`400` bad `since`, `404` unknown match) |
| `GET /api/matches/:id/scorecard?loop=<n>` | Public | Full batting/bowling scorecard, extras, result, and top 3 predictors for `loop` |
| `GET /api/matches/:id/summaries?loop=<n>` | Public | Stored AI innings summaries (recap + 3 highlights) from `match_summaries` |
| `POST /api/matches/:id/simulate` | Admin | Advances 1 delivery (`200`), `401` no token, `403` fan, `404` unknown match, `503` if server lacks simulator lock |
| `POST /api/matches/:id/predictions` | User | Submits `{innings, over, bucket}` (`0-5`, `6-10`, `11+`); `201`, `400`, `401`, `409` locked/duplicate |
| `GET /api/matches/:id/predictions` | User | Lists authenticated user's predictions (`LIMIT 50`) |
| `GET /api/matches/:id/leaderboard` | Public | Ranked leaderboard `{rank, userId, name, points, correct, total}` |
| `GET /api/matches/:id/chat` | Public | Last 50 chat messages, oldest first |
| `POST /api/matches/:id/chat` | User | Posts `{text}` (1–300 chars); `201`, `400`, `401`, `404`, `422` moderated, `429` (>5 msgs/10s) |
| `POST /api/matches/:id/ask` | Public | Data-grounded Q&A `{question}` (1–200 chars); returns `{"answer":"..."}` (`400`, `404`, `429` >12/min) |
| `WS /ws?matchId=<id>&since=<seq>` | Public | Streams `ball`, `commentary`, `chat`, `leaderboard`, and `match_reset` JSON events |

---

## How to Run Tests & Checks

- **Full test suite (13 suites, 49 tests):**
  ```bash
  npm test
  ```
- **Validate demo match cricket rules (10 loops):**
  ```bash
  npm run validate:demo
  ```
- **Build production React bundle:**
  ```bash
  npm run build
  ```
- **Run specific unit tests (without remote DB):**
  ```bash
  node --test tests/score.test.js tests/ask40.test.js tests/demoNoLlm.test.js tests/groqBackup.test.js
  ```

Latest observed verification after final code changes: `npm test` exited `0` (`49` passed, `0` failed, `0` skipped across `13` suites), `npm run build` exited `0` (`45` Vite modules), and `npm run validate:demo` exited `0`.

---

## Feature Status vs `BRIEF.md`

| Requirement | Status | Implementation Notes |
|---|---|---|
| **M1** Auth & roles (`fan`, `admin`) | **Built** | `server/routes/auth.js`, `server/middleware/auth.js`, bcrypt + 7-day JWT, DB role checks |
| **M2** Live feed & scoreboard math | **Built** | `server/score.js`, `server/simulator.js`, strictly increasing `seq`, legal-ball overs, CRR/RRR |
| **M3** Realtime WS fan-out & `since` catch-up | **Built** | `server/ws.js`, `since` DB catch-up + live buffer deduplication, 30s ping/pong heartbeat |
| **M4** Predictions & leaderboard | **Built** | `server/routes/predictions.js`, `server/predictions.js`, row-locked next-over window, auto-scoring (`10`/`3`/`0`) |
| **M5** Fan chat, rate limit & moderation | **Built** | `server/routes/chat.js`, `server/moderation.js` (EN/HI/TE word list) + LLM check (`422`), `429` at 5/10s |
| **M6** AI commentary & Ask the Match | **Built** | `server/data/demoCommentary.json` (238 lines), async queue, `server/ask.js` (19+ intents, zero invented stats) |
| **M7** Product quality & responsive UI | **Built** | Multi-page React UI (`Night Stadium`/`Daylight Arena`), 375px+ mobile bottom nav, keyboard/ARIA, skeletons |
| **G1** Scale WebSocket hub with Redis pub/sub | **Not built** | Single-process in-memory WS rooms; multi-instance scaling uses Postgres advisory lock for simulator only |
| **G2** AI innings summary with 3 highlights | **Built** | `server/summaries.js`, background queue at innings end, `match_summaries` table, `GET /summaries` |
| **Bonus** Push notifications for wickets | **Not built** | In-page live scoreboard animations only (no Web Push / VAPID) |
| **Bonus** Offline PWA for scorecard | **Not built** | No service worker or web app manifest |
| **Bonus** Voice "Ask the match" | **Built** | `client/src/components/AskPanel.jsx` via Web Speech API (`lang = 'en-IN'`), permission/no-speech errors, hidden if unsupported |

---

## Known Limitations

- **Reverse-proxy WebSocket close codes on Render:** Over `wss://krikbuzz-live-x0bv.onrender.com/ws`, connections with bad `since` or unknown `matchId` immediately receive `{"type":"error","code":4001|4004,"error":"..."}` frames, while Render's proxy did not propagate the server-initiated `4001`/`4004` close event to the external client within 12 seconds (locally `tests/ws.test.js` receives `4000`/`4001`/`4004` directly).
- **Single-instance in-memory state:** WebSocket rooms, HTTP rate-limit counters (`server/middleware/rateLimit.js`), and the Ask response cache live in Node process memory rather than Redis.
- **Voice Ask browser support:** Web Speech API (`SpeechRecognition` / `webkitSpeechRecognition`) is primarily available in Chromium/Chrome/Edge browsers; unsupported browsers hide the mic button and keep text input active.
- **No toss or venue metadata:** `matches` does not store toss or venue fields, so Ask explicitly replies that they are not recorded.

---

## AI Usage Log

- **Antigravity (code):** Implemented backend modules (`server/`), database schema/migrations (`schema.sql`), deterministic demo simulator (`demoMatch.js`), React/Vite UI redesign (`client/src/`), automated tests (`tests/`), live Render debugging (fixing the Loop 2–36 commentary quota drain, expanding Ask intents and typo tolerance, adding Groq backup and WebSocket error frames), and repository documentation.
- **Claude (planning & prompts):** Architecture planning, schema/API specification alignment with `BRIEF.md`, build-order breakdown, and feature/redesign prompts.
- **Gemini & Groq (in-app runtime):** Gemini (`gemini-3.5-flash-lite`) generated pre-cached demo ball commentary in `server/data/demoCommentary.json` and runs in-app for background innings summaries (`G2`), chat moderation fallback, Ask intent classification (with Groq `openai/gpt-oss-20b` backup on `429`/timeout/error), and non-demo/admin ball commentary; server code computes every score and statistic directly.
- **Verified directly by me:** Reviewed `BRIEF.md` and `ASSUMPTIONS.md`, executed `npm test` (`49/49` passing), `npm run build`, and `npm run validate:demo`, tested all live endpoints and WebSocket behavior against `https://krikbuzz-live-x0bv.onrender.com/` using seeded test accounts, and audited the full Git commit history (`git rev-list --all`) to confirm no `.env`, personal emails, DB URLs, JWT secrets, or API keys were ever committed.
