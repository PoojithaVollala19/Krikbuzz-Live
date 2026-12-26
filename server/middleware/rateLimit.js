/**
 * Simple in-memory sliding-window rate limiter.
 * Relies on app.set('trust proxy', 1) when running behind Render's proxy.
 */
function createRateLimiter({
  windowMs = 60_000,
  max = 15,
  keyFn = (req) => req.ip,
  message = 'Too many attempts, please try again later',
} = {}) {
  const hits = new Map();

  // Periodically prune expired keys so memory stays bounded
  const cleanupTimer = setInterval(() => {
    const cutoff = Date.now() - windowMs;
    for (const [key, timestamps] of hits.entries()) {
      const recent = timestamps.filter((t) => t > cutoff);
      if (recent.length === 0) {
        hits.delete(key);
      } else {
        hits.set(key, recent);
      }
    }
  }, Math.max(windowMs, 30_000));

  if (typeof cleanupTimer.unref === 'function') {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = String(keyFn(req) || 'unknown');

    const prev = hits.get(key) || [];
    const recent = prev.filter((t) => t > cutoff);

    if (recent.length >= max) {
      hits.set(key, recent);
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ error: message });
    }

    recent.push(now);
    hits.set(key, recent);
    return next();
  };
}

module.exports = { createRateLimiter };
