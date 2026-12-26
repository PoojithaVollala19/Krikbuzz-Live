-- Krikbuzz Live Database Schema (PostgreSQL / Supabase)

-- 1. USERS
CREATE TABLE IF NOT EXISTS users (
  id            SERIAL PRIMARY KEY,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'fan' CHECK (role IN ('fan', 'admin')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_users_email_lower
  ON users (LOWER(email));


-- 2. MATCHES (TEXT id so always-live demo match has id = 'demo')
CREATE TABLE IF NOT EXISTS matches (
  id              TEXT PRIMARY KEY,
  title           TEXT NOT NULL,
  format          TEXT NOT NULL DEFAULT 'T20',
  overs_limit     INTEGER NOT NULL DEFAULT 20 CHECK (overs_limit > 0),
  team_home       TEXT NOT NULL,
  team_away       TEXT NOT NULL,
  batting_team    TEXT NOT NULL,
  bowling_team    TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'live'
                    CHECK (status IN ('upcoming', 'live', 'innings_break', 'completed')),
  current_innings INTEGER NOT NULL DEFAULT 1 CHECK (current_innings IN (1, 2)),
  loop_num        INTEGER NOT NULL DEFAULT 1 CHECK (loop_num >= 1),
  runs            INTEGER NOT NULL DEFAULT 0 CHECK (runs >= 0),
  wickets         INTEGER NOT NULL DEFAULT 0 CHECK (wickets BETWEEN 0 AND 10),
  legal_balls     INTEGER NOT NULL DEFAULT 0 CHECK (legal_balls >= 0),
  target          INTEGER CHECK (target IS NULL OR target > 0),
  last_seq        INTEGER NOT NULL DEFAULT 0 CHECK (last_seq >= 0),
  result_text     TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_status
  ON matches (status);


-- 3. BALLS (every delivery stored with strictly increasing seq per match)
CREATE TABLE IF NOT EXISTS balls (
  id                  BIGSERIAL PRIMARY KEY,
  match_id            TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seq                 INTEGER NOT NULL CHECK (seq > 0),
  loop_num            INTEGER NOT NULL DEFAULT 1 CHECK (loop_num >= 1),
  innings             INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num            INTEGER NOT NULL CHECK (over_num >= 1),
  ball_num            INTEGER NOT NULL CHECK (ball_num >= 1),
  legal_ball_in_over  INTEGER NOT NULL CHECK (legal_ball_in_over BETWEEN 0 AND 6),
  batting_team        TEXT NOT NULL,
  batsman             TEXT NOT NULL,
  non_striker         TEXT NOT NULL,
  bowler              TEXT NOT NULL,
  runs_off_bat        INTEGER NOT NULL DEFAULT 0 CHECK (runs_off_bat >= 0),
  extras              INTEGER NOT NULL DEFAULT 0 CHECK (extras >= 0),
  extra_type          TEXT CHECK (extra_type IN ('wide', 'noball', 'bye', 'legbye')),
  total_runs          INTEGER NOT NULL CHECK (total_runs >= 0),
  is_legal            BOOLEAN NOT NULL DEFAULT TRUE,
  is_four             BOOLEAN NOT NULL DEFAULT FALSE,
  is_six              BOOLEAN NOT NULL DEFAULT FALSE,
  is_wicket           BOOLEAN NOT NULL DEFAULT FALSE,
  wicket_type         TEXT,
  player_out          TEXT,
  commentary          TEXT,
  score_runs          INTEGER NOT NULL CHECK (score_runs >= 0),
  score_wickets       INTEGER NOT NULL CHECK (score_wickets BETWEEN 0 AND 10),
  score_legal_balls   INTEGER NOT NULL CHECK (score_legal_balls >= 0),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_balls_match_seq UNIQUE (match_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_balls_match_seq
  ON balls (match_id, seq);

CREATE INDEX IF NOT EXISTS idx_balls_match_loop
  ON balls (match_id, loop_num);

CREATE INDEX IF NOT EXISTS idx_balls_match_loop_innings_over
  ON balls (match_id, loop_num, innings, over_num);


-- 4. PREDICTIONS (one prediction per fan per over per loop; points kept across loops)
CREATE TABLE IF NOT EXISTS predictions (
  id            BIGSERIAL PRIMARY KEY,
  match_id      TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  loop_num      INTEGER NOT NULL DEFAULT 1 CHECK (loop_num >= 1),
  innings       INTEGER NOT NULL CHECK (innings IN (1, 2)),
  over_num      INTEGER NOT NULL CHECK (over_num >= 1),
  bucket        TEXT NOT NULL CHECK (bucket IN ('0-5', '6-10', '11+')),
  actual_runs   INTEGER CHECK (actual_runs IS NULL OR actual_runs >= 0),
  actual_bucket TEXT CHECK (actual_bucket IS NULL OR actual_bucket IN ('0-5', '6-10', '11+')),
  points        INTEGER CHECK (points IS NULL OR points IN (0, 3, 10)),
  scored_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_predictions_user_over UNIQUE (match_id, loop_num, user_id, innings, over_num)
);

CREATE INDEX IF NOT EXISTS idx_predictions_unscored
  ON predictions (match_id, loop_num, innings, over_num)
  WHERE points IS NULL;

CREATE INDEX IF NOT EXISTS idx_predictions_leaderboard
  ON predictions (match_id, user_id, points);


-- 5. CHAT MESSAGES
CREATE TABLE IF NOT EXISTS chat_messages (
  id          BIGSERIAL PRIMARY KEY,
  match_id    TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_name   TEXT NOT NULL,
  text        TEXT NOT NULL CHECK (char_length(text) BETWEEN 1 AND 500),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_chat_match_created
  ON chat_messages (match_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_chat_user_created
  ON chat_messages (user_id, created_at DESC);


-- 6. MATCH SUMMARIES (one AI summary with 3 highlights per innings per loop)
CREATE TABLE IF NOT EXISTS match_summaries (
  id            BIGSERIAL PRIMARY KEY,
  match_id      TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  loop_num      INTEGER NOT NULL DEFAULT 1 CHECK (loop_num >= 1),
  innings       INTEGER NOT NULL CHECK (innings IN (1, 2)),
  summary_text  TEXT NOT NULL,
  highlights    JSONB NOT NULL,
  total_runs    INTEGER NOT NULL CHECK (total_runs >= 0),
  total_wickets INTEGER NOT NULL CHECK (total_wickets BETWEEN 0 AND 10),
  total_overs   TEXT NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  CONSTRAINT uq_match_summaries_innings UNIQUE (match_id, loop_num, innings)
);
