const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');

const { PORT, CALLBACK_URL } = require('./utils/config');
const {
  checkConnection,
  initializeDatabase,
  createDatabaseIfNotExists,
  closePool,
} = require('./db/init');

const app = express();

// ─── SSL Configuration ────────────────────────────────────────────────────────
const sslOptions = {
  key: fs.readFileSync(path.join(__dirname, 'ssl', 'private.key')),
  cert: fs.readFileSync(path.join(__dirname, 'ssl', 'certificate.crt')),
  // If using a CA bundle:
  // ca: fs.readFileSync(path.join(__dirname, 'ssl', 'ca_bundle.crt')),
};

// ─── Middleware ───────────────────────────────────────────────────────────────

app.use(express.json());
app.use(express.static(path.join(__dirname)));

// ─── API routes ───────────────────────────────────────────────────────────────

app.use('/api/v1/awashussd', require('./routes/awashUssd'));

// ─── Health check ─────────────────────────────────────────────────────────────

app.get('/api/v1/awashussd/health', async (req, res) => {
  try {
    await checkConnection();
    res.json({ status: 'OK', database: 'Connected' });
  } catch (error) {
    res.status(500).json({
      status: 'Error',
      database: 'Disconnected',
      error: error.message,
    });
  }
});

// ─── Page routes ──────────────────────────────────────────────────────────────

const page = (file) => (req, res) =>
  res.sendFile(path.join(__dirname, 'pages', file));

app.get('/', page('index.html'));
app.get('/dashboard', page('dashboard.html'));
app.get('/payments', page('payments.html'));
app.get('/callbacks', page('callbacks.html'));
app.get('/transactions', page('transactions.html'));

// ─── Server bootstrap ─────────────────────────────────────────────────────────

async function startServer() {
  try {
    await createDatabaseIfNotExists();
    await initializeDatabase();
    await checkConnection();

https.createServer(sslOptions, app).listen(PORT, '0.0.0.0', () => {
 
  console.log(`\n✅ AwashUssd HTTPS Server is running on port ${PORT}`);
  console.log(`📌 Callback URL: ${CALLBACK_URL}`);
});

  } catch (error) {
    console.error('❌ Failed to start server:', error);
    process.exit(1);
  }
}

startServer();

// ─── Graceful shutdown ────────────────────────────────────────────────────────

async function shutdown(signal) {
  console.log(`${signal} received — closing database connections…`);
  await closePool();
  process.exit(0);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

module.exports = app;