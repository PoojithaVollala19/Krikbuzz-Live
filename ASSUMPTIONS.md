# Assumptions & Design Decisions

Source of truth: `BRIEF.md`.

1. **Sequence numbers (`seq`)**: `seq` is strictly increasing per match and never resets on a new loop, server restart, or admin reset. The WebSocket `match_reset` event only tells connected clients to clear their scoreboard/feed UI for the new loop while continuing to track the increasing `seq`.
2. **Loop tracking (`loop_num`)**: `matches`, `balls`, `predictions`, and `match_summaries` store `loop_num` (starting at `1`). Uniqueness for predictions (`(match_id, loop_num, user_id, innings, over_num)`) and summaries (`(match_id, loop_num, innings)`) is scoped by `loop_num` so new loops do not overwrite or conflict with earlier loops.
3. **Ball retention**: Demo balls older than the latest 100 loops (`loop_num <= current_loop - 100`) are deleted during loop transitions, while `matches.last_seq` and `predictions` (leaderboard points) are preserved forever.
4. **Over numbering & prediction window**:
   - Overs are 1-indexed (`over: 1` = deliveries `0.1`–`0.6`, `over: 2` = deliveries `1.1`–`1.6`).
   - Fans can predict **only the single next over**.
   - During the last over of innings 1 (`over === overs_limit`), the next predictable over is `(innings: 2, over: 1)` of the same loop.
   - During the last over of innings 2 (`over === overs_limit`), the next predictable over is `(innings: 1, over: 1)` of `loop_num + 1`.
5. **Prediction scoring**: Scored automatically when the target over finishes: `10` points for exact bucket (`0-5`, `6-10`, `11+`), `3` points for an adjacent bucket (`0-5` <-> `6-10`, `6-10` <-> `11+`), and `0` otherwise (`0-5` vs `11+`).
6. **Simulator timing**: Fixed-schedule timer (`BALL_INTERVAL_MS`, default `2500` ms) with an in-flight guard so two ticks never overlap and DB time does not drift the cadence. Logs a warning if the gap between ticks exceeds `3000` ms. `DEMO_OVERS` defaults to `20`.
7. **WebSocket catch-up**: `/ws?matchId=<id>&since=<seq>` replays missed balls (`seq > since`) in order before live balls. If `since` is omitted, the client receives only new live balls from connection time onward.
8. **AI commentary**: Pre-generated for demo deliveries in batches of 20 and saved to a local JSON file under `server/data/`. Live LLM commentary is called asynchronously only if a ball has no saved line, never blocking ball delivery.
9. **Chat moderation**: Runs a fast local word list first, then the LLM check. If the LLM fails or is unavailable, the word list still enforces moderation. Blocked messages return HTTP `422`.
10. **Ask the match (`POST /api/matches/:id/ask`)**: Rate-limited per IP/user. The LLM only classifies the question type; server code queries PostgreSQL and formats all numbers, refusing questions that stored data cannot answer.
11. **Auth & roles**: `POST /api/auth/signup` always assigns role `'fan'`. An admin account can be seeded from `ADMIN_EMAIL` and `ADMIN_PASSWORD` environment variables.
