'use strict';

const express = require('express');
const jwt = require('jsonwebtoken');
const VoinNode = require('./voin-node');
const { initDB } = require('./database');

const JWT_ISSUER = 'voin-api';
const JWT_AUDIENCE = 'voin-client';

function createApp({
  node,
  assistant = null,
  jwtSecret = process.env.VOIN_JWT_SECRET,
  allowedOrigins = (process.env.VOIN_ALLOWED_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean),
  rateLimitWindowMs = 60_000,
  rateLimitMax = 60
} = {}) {
  if (typeof jwtSecret !== 'string' || Buffer.byteLength(jwtSecret, 'utf8') < 32) {
    throw new Error('VOIN_JWT_SECRET wajib tersedia dan minimal 32 byte.');
  }
  if (!Array.isArray(allowedOrigins) || allowedOrigins.some(origin => {
    try { return new URL(origin).origin !== origin; } catch { return true; }
  })) {
    throw new Error('VOIN_ALLOWED_ORIGINS harus berupa daftar origin HTTPS/HTTP yang valid tanpa path.');
  }
  if (!node || typeof node.getAccountState !== 'function') {
    throw new Error('Instans node ledger wajib diberikan.');
  }

  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      'X-Frame-Options': 'DENY',
      'Cache-Control': 'no-store'
    });
    next();
  });

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && !allowedOrigins.includes(origin)) {
      return res.status(403).json({ success: false, message: 'Origin tidak diizinkan.' });
    }
    if (origin) {
      res.set('Access-Control-Allow-Origin', origin);
      res.set('Vary', 'Origin');
      res.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
      res.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    }
    if (req.method === 'OPTIONS') return res.sendStatus(origin ? 204 : 403);
    next();
  });

  app.use(express.json({ limit: '16kb', strict: true, type: 'application/json' }));

  const windows = new Map();
  app.use('/api', (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket.remoteAddress || 'unknown';
    let entry = windows.get(key);
    if (!entry || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + rateLimitWindowMs };
      windows.set(key, entry);
    }
    entry.count += 1;
    res.set('RateLimit-Limit', String(rateLimitMax));
    res.set('RateLimit-Remaining', String(Math.max(0, rateLimitMax - entry.count)));
    if (entry.count > rateLimitMax) return res.status(429).json({ success: false, message: 'Terlalu banyak permintaan.' });
    next();
  });

  function authenticateToken(req, res, next) {
    const header = req.get('authorization') || '';
    const match = /^Bearer ([A-Za-z0-9._~-]+)$/.exec(header);
    if (!match) return res.status(401).json({ success: false, message: 'Bearer token diperlukan.' });
    try {
      const claims = jwt.verify(match[1], jwtSecret, {
        algorithms: ['HS256'],
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        clockTolerance: 5
      });
      if (!claims || typeof claims.wallet !== 'string' || claims.wallet.length < 20 || claims.wallet.length > 160) {
        return res.status(403).json({ success: false, message: 'Identitas wallet pada token tidak valid.' });
      }
      req.user = Object.freeze({ wallet: claims.wallet });
      return next();
    } catch {
      return res.status(401).json({ success: false, message: 'Token tidak valid atau kedaluwarsa.' });
    }
  }

  app.get('/health', (_req, res) => res.json({ success: true, service: 'voin-api' }));

  // Legacy PIN login and server-side demo-wallet signing are intentionally disabled.
  app.post('/api/login', (_req, res) => res.status(410).json({
    success: false,
    message: 'Login PIN demo dinonaktifkan. Gunakan alur autentikasi wallet yang ditinjau secara terpisah.'
  }));

  app.get('/api/balance', authenticateToken, async (req, res) => {
    try {
      // Wallet identity is derived only from the verified token, never request parameters.
      const account = await node.getAccountState(req.user.wallet);
      if (!account) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
      return res.json({
        success: true,
        wallet: req.user.wallet,
        balance: account.balance.toString(),
        nonce: account.nonce.toString()
      });
    } catch {
      return res.status(500).json({ success: false, message: 'Gagal mengambil data akun.' });
    }
  });

  app.get('/api/wallets/:wallet/balance', authenticateToken, async (req, res) => {
    if (req.params.wallet !== req.user.wallet) {
      return res.status(403).json({ success: false, message: 'Akses ke wallet lain ditolak.' });
    }
    try {
      const account = await node.getAccountState(req.user.wallet);
      if (!account) return res.status(404).json({ success: false, message: 'Akun tidak ditemukan.' });
      return res.json({ success: true, wallet: req.user.wallet, balance: account.balance.toString(), nonce: account.nonce.toString() });
    } catch {
      return res.status(500).json({ success: false, message: 'Gagal mengambil data akun.' });
    }
  });

  app.post('/api/transfer', authenticateToken, (_req, res) => res.status(410).json({
    success: false,
    message: 'Transfer bertanda tangan server dinonaktifkan. API ini tidak menyimpan atau menandatangani kunci pengguna.'
  }));

  app.post('/api/chat', authenticateToken, async (req, res) => {
    if (!assistant || typeof assistant.chat !== 'function') {
      return res.status(503).json({ success: false, message: 'Layanan chat tidak tersedia.' });
    }
    if (!req.body || typeof req.body.message !== 'string' || req.body.message.length < 1 || req.body.message.length > 4000) {
      return res.status(400).json({ success: false, message: 'Pesan tidak valid.' });
    }
    try {
      const reply = await assistant.chat(req.body.message, req.user.wallet);
      return res.json({ reply });
    } catch {
      return res.status(500).json({ success: false, message: 'Sistem AI gagal memproses.' });
    }
  });

  app.use((err, _req, res, _next) => {
    if (err && (err.type === 'entity.too.large' || err.type === 'entity.parse.failed')) {
      return res.status(err.type === 'entity.too.large' ? 413 : 400).json({ success: false, message: 'Permintaan JSON tidak valid.' });
    }
    return res.status(500).json({ success: false, message: 'Kesalahan server.' });
  });

  return app;
}

async function startServer() {
  await initDB();
  const chainId = process.env.VOIN_CHAIN_ID || 'voin-testnet-alpha';
  const node = new VoinNode(chainId);
  const app = createApp({ node });
  const port = Number(process.env.PORT || 3000);
  return app.listen(port, () => {
    console.log('VOIN API test service listening on port ' + port);
  });
}

if (require.main === module) {
  startServer().catch(error => {
    console.error('VOIN API startup blocked:', error.message);
    process.exitCode = 1;
  });
}

module.exports = { createApp, startServer, JWT_ISSUER, JWT_AUDIENCE };
