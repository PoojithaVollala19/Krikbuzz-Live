const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../db');
const { signToken } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimit');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BCRYPT_ROUNDS = 10;

const authLimiter = createRateLimiter({
  windowMs: 60_000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 20,
  keyFn: (req) => `${req.ip}:${req.path}`,
  message: 'Too many authentication attempts, please try again later',
});

function normalizeEmail(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase();
}

function validatePassword(raw) {
  if (typeof raw !== 'string') return null;
  if (raw.length < 8 || raw.length > 128) return null;
  return raw;
}

// POST /api/auth/signup { email, password, name } -> 201 { token, user }
router.post('/signup', authLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = validatePassword(req.body?.password);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';

    if (!email || !EMAIL_RE.test(email)) {
      return res.status(400).json({ error: 'Valid email is required' });
    }
    if (!password) {
      return res.status(400).json({ error: 'Password must be at least 8 characters' });
    }
    if (!name || name.length > 80) {
      return res.status(400).json({ error: 'Name is required (1 to 80 characters)' });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    // Server always assigns 'fan' regardless of any role field sent by the client
    let user;
    try {
      const { rows } = await query(
        `INSERT INTO users (email, password_hash, name, role)
         VALUES ($1, $2, $3, 'fan')
         RETURNING id, email, name, role`,
        [email, passwordHash, name]
      );
      user = rows[0];
    } catch (err) {
      if (err.code === '23505') {
        return res.status(409).json({ error: 'Email is already registered' });
      }
      throw err;
    }

    const token = signToken(user);
    return res.status(201).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

// POST /api/auth/login { email, password } -> 200 { token, user }
router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const email = normalizeEmail(req.body?.email);
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !EMAIL_RE.test(email) || !password) {
      return res.status(400).json({ error: 'Valid email and password are required' });
    }

    const { rows } = await query(
      `SELECT id, email, name, role, password_hash
       FROM users
       WHERE LOWER(email) = $1`,
      [email]
    );

    const invalidMessage = 'Invalid email or password';
    if (rows.length === 0) {
      return res.status(401).json({ error: invalidMessage });
    }

    const row = rows[0];
    const matches = await bcrypt.compare(password, row.password_hash);
    if (!matches) {
      return res.status(401).json({ error: invalidMessage });
    }

    const user = {
      id: row.id,
      email: row.email,
      name: row.name,
      role: row.role,
    };
    const token = signToken(user);
    return res.status(200).json({ token, user });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
