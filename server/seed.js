require('dotenv/config');
const bcrypt = require('bcryptjs');
const { pool, query } = require('./db');

const BCRYPT_ROUNDS = 10;

async function upsertSeedUser({ email, password, name, role }) {
  const normalized = email.trim().toLowerCase();
  if (password.length < 8) {
    throw new Error(`Password for ${role} seed user must be at least 8 characters`);
  }
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const { rows } = await query(
    `INSERT INTO users (email, password_hash, name, role)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT ((LOWER(email))) DO UPDATE
       SET password_hash = EXCLUDED.password_hash,
           name = EXCLUDED.name,
           role = EXCLUDED.role
     RETURNING id, email, name, role`,
    [normalized, passwordHash, name, role]
  );

  return rows[0];
}

async function seedUsers() {
  const seeded = [];

  if (process.env.FAN_EMAIL && process.env.FAN_PASSWORD) {
    const fan = await upsertSeedUser({
      email: process.env.FAN_EMAIL,
      password: process.env.FAN_PASSWORD,
      name: 'Test Fan',
      role: 'fan',
    });
    seeded.push(fan);
  } else {
    console.warn('[db:seed] Skipping fan seed: FAN_EMAIL and FAN_PASSWORD must both be set');
  }

  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD) {
    const admin = await upsertSeedUser({
      email: process.env.ADMIN_EMAIL,
      password: process.env.ADMIN_PASSWORD,
      name: 'Match Admin',
      role: 'admin',
    });
    seeded.push(admin);
  } else {
    console.warn('[db:seed] Skipping admin seed: ADMIN_EMAIL and ADMIN_PASSWORD must both be set');
  }

  if (seeded.length === 0) {
    throw new Error('No seed users configured. Set FAN_EMAIL/FAN_PASSWORD and ADMIN_EMAIL/ADMIN_PASSWORD.');
  }

  return seeded;
}

if (require.main === module) {
  seedUsers()
    .then((users) => {
      console.log('[db:seed] Seeded users:', users);
      return pool.end();
    })
    .catch((err) => {
      console.error('[db:seed] Failed:', err.message);
      pool.end().finally(() => process.exit(1));
    });
}

module.exports = { seedUsers };
