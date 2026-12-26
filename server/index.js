require('dotenv/config');
const fs = require('fs');
const http = require('http');
const path = require('path');
const express = require('express');
const { pool, checkConnection } = require('./db');
const authRouter = require('./routes/auth');
const matchesRouter = require('./routes/matches');
const { createSimulator, createSimulatorLeader } = require('./simulator');
const { createWsHub } = require('./ws');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

// Trust Render's reverse proxy so req.ip reflects the real client IP for rate limiting
app.set('trust proxy', 1);
app.use(express.json());

// Required contract: GET /api/health -> { "status": "ok" }
app.get('/api/health', async (req, res) => {
  try {
    await checkConnection();
    res.json({ status: 'ok' });
  } catch (err) {
    res.status(500).json({ error: 'Database unavailable' });
  }
});

app.use('/api/auth', authRouter);
app.use('/api/matches', matchesRouter);

// Unknown /api routes always return JSON 404 (never HTML)
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Serve built React app when client/dist exists; non-API GET routes return index.html
const clientDistPath = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

// Global error handler
app.use((err, req, res, next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

async function startServer() {
  if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.trim()) {
    console.error('[server] Startup failed: DATABASE_URL environment variable is required.');
    process.exit(1);
  }
  if (!process.env.JWT_SECRET || !process.env.JWT_SECRET.trim()) {
    console.error('[server] Startup failed: JWT_SECRET environment variable is required.');
    process.exit(1);
  }

  // Warm the database pool before starting the simulator
  try {
    await checkConnection();
    console.log('[db] Connection warmed');
  } catch (err) {
    console.warn(`[db] Warmup failed (will retry): ${err.message}`);
  }

  const server = http.createServer(app);
  const wsHub = createWsHub({ server });
  const simulator = createSimulator({
    matchId: 'demo',
    onBallSaved: (result) => wsHub.broadcastBall(result),
  });

  const simulatorEnabled = process.env.ENABLE_SIMULATOR !== 'false';
  const leader = simulatorEnabled
    ? createSimulatorLeader({ matchId: 'demo', simulator })
    : null;

  app.locals.simulatorControl = {
    isLockHolder: () => Boolean(leader?.isLockHolder()),
    triggerStep: (id) => simulator.triggerStep(id),
  };

  await new Promise((resolve) => {
    server.listen(PORT, HOST, () => {
      console.log(`[server] Listening on http://${HOST}:${PORT}`);
      if (leader) {
        leader.start();
      } else {
        console.log('[simulator] Disabled via ENABLE_SIMULATOR=false');
      }
      resolve();
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[server] Received ${signal}; shutting down gracefully...`);

    const forceTimer = setTimeout(() => {
      console.error('[server] Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, 10000);
    if (typeof forceTimer.unref === 'function') {
      forceTimer.unref();
    }

    try {
      if (leader) {
        await leader.stop();
      } else {
        simulator.stop();
        await simulator.waitForIdle();
      }
      wsHub.close();
      await new Promise((resolve) => server.close(resolve));
      await pool.end();
      clearTimeout(forceTimer);
      process.exit(0);
    } catch (err) {
      console.error('[server] Shutdown error:', err.message);
      process.exit(1);
    }
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return { server, wsHub, simulator, leader };
}

if (require.main === module) {
  startServer().catch((err) => {
    console.error('[server] Startup failed:', err.message);
    process.exit(1);
  });
}

module.exports = { app, startServer };
