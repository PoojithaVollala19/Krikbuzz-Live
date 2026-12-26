require('dotenv/config');
const fs = require('fs');
const path = require('path');
const { pool, query } = require('./db');

async function initDb() {
  const schemaPath = path.join(__dirname, 'schema.sql');
  const schemaSql = fs.readFileSync(schemaPath, 'utf8');

  await query(schemaSql);

  const demoOvers = Number(process.env.DEMO_OVERS) || 20;

  await query(
    `INSERT INTO matches (
       id, title, format, overs_limit, team_home, team_away,
       batting_team, bowling_team, status, current_innings, loop_num
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
     ON CONFLICT (id) DO NOTHING`,
    [
      'demo',
      'India vs Australia - T20 Live Demo',
      'T20',
      demoOvers,
      'India',
      'Australia',
      'India',
      'Australia',
      'live',
      1,
      1,
    ]
  );

  const { rows } = await query(
    `SELECT id, title, overs_limit, status, current_innings, loop_num, last_seq
     FROM matches
     WHERE id = $1`,
    ['demo']
  );

  return rows[0];
}

if (require.main === module) {
  initDb()
    .then((demoMatch) => {
      console.log('[db:init] Schema applied and demo match ready:', demoMatch);
      return pool.end();
    })
    .catch((err) => {
      console.error('[db:init] Failed:', err.message);
      pool.end().finally(() => process.exit(1));
    });
}

module.exports = { initDb };
