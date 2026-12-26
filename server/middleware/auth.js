const jwt = require('jsonwebtoken');
const { query } = require('../db');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

function signToken(user) {
  return jwt.sign(
    { userId: user.id },
    getJwtSecret(),
    { expiresIn: '7d' }
  );
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const token = header.slice(7).trim();
  if (!token) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  let payload;
  try {
    payload = jwt.verify(token, getJwtSecret());
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  if (!payload || !Number.isInteger(Number(payload.userId))) {
    return res.status(401).json({ error: 'Invalid or expired token' });
  }

  try {
    // Always read the current role from the database, never from client input or token claims
    const { rows } = await query(
      'SELECT id, email, name, role FROM users WHERE id = $1',
      [Number(payload.userId)]
    );
    if (rows.length === 0) {
      return res.status(401).json({ error: 'Authentication required' });
    }

    req.user = rows[0];
    return next();
  } catch (err) {
    return next(err);
  }
}

function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({ error: 'Admin access required' });
  }
  return next();
}

module.exports = {
  getJwtSecret,
  signToken,
  requireAuth,
  requireAdmin,
};
