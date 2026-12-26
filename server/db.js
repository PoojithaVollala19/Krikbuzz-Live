const { Pool, Client } = require('pg');

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  console.warn('[db] DATABASE_URL is not set. Database queries will fail until .env is configured.');
}

function resolveSslOption(connStr) {
  const isLocalhost =
    connStr &&
    (connStr.includes('localhost') || connStr.includes('127.0.0.1'));

  const useSsl =
    process.env.PGSSL === 'true' ||
    (Boolean(connStr) && !isLocalhost && process.env.PGSSL !== 'false');

  return useSsl ? { rejectUnauthorized: false } : false;
}

const pool = new Pool({
  connectionString,
  ssl: resolveSslOption(connectionString),
  min: 1,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 10000,
});

pool.on('error', (err) => {
  console.error('[db] Unexpected pool error:', err.message);
});

function createDedicatedClient() {
  return new Client({
    connectionString,
    ssl: resolveSslOption(connectionString),
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
    connectionTimeoutMillis: 10000,
  });
}

async function query(text, params = []) {
  return pool.query(text, params);
}

async function withTransaction(fn) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function checkConnection() {
  const result = await pool.query('SELECT NOW() AS now');
  return result.rows[0];
}

module.exports = {
  pool,
  createDedicatedClient,
  query,
  withTransaction,
  checkConnection,
};
