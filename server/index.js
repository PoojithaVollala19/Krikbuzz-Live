require('dotenv/config');
const fs = require('fs');
const path = require('path');
const express = require('express');
const { checkConnection } = require('./db');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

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

// Serve built React app when client/dist exists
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

// 404 for unknown API routes
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error('[server] Unhandled error:', err);
  res.status(500).json({ error: 'Internal server error' });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`[server] Listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
