'use strict';

const express = require('express');
const cors = require('cors');

function createApp({ allowedOrigins = (process.env.CORS_ORIGINS || '').split(',').map(v => v.trim()).filter(Boolean), clock = () => Date.now() } = {}) {
  if (allowedOrigins.includes('*')) throw new Error('Wildcard CORS is forbidden');
  const app = express();
  const originSet = new Set(allowedOrigins);
  const windows = new Map();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cache-Control', 'no-store');
    if (process.env.NODE_ENV === 'production') res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  });
  app.use(cors({ origin(origin, callback) {
    if (!origin) return callback(null, false);
    if (!originSet.has(origin)) return callback(new Error('Origin not allowed by CORS'));
    return callback(null, origin);
  }, credentials: false, methods: ['GET', 'POST'], allowedHeaders: ['Content-Type', 'Authorization'], maxAge: 600 }));
  app.use(express.json({ limit: '32kb', strict: true }));
  app.use('/api', (req, res, next) => {
    const key = req.ip || 'unknown'; const now = clock(); const current = windows.get(key);
    if (!current || now - current.start >= 60000) windows.set(key, { start: now, count: 1 });
    else if (++current.count > 60) return res.status(429).json({ success: false, message: 'Terlalu banyak permintaan. Coba lagi nanti.' });
    next();
  });
  app.get('/api/health', (_req, res) => res.status(200).json({
    success: true, service: 'voin-api', securityMode: 'restricted',
    walletSigning: 'client-side-only', pqcMainnetEnabled: false
  }));
  const disabled = (_req, res) => res.status(410).json({
    success: false, code: 'LEGACY_DEMO_DISABLED',
    message: 'Endpoint demo lama dinonaktifkan. Gunakan wallet client-side dan API protokol yang telah diaudit.'
  });
  app.all(['/api/login', '/api/transfer', '/api/balance'], disabled);
  app.use((err, _req, res, _next) => {
    const status = err.status === 413 ? 413 : 400;
    res.status(status).json({ success: false, message: status === 413 ? 'Payload terlalu besar.' : 'Permintaan tidak valid atau origin tidak diizinkan.' });
  });
  return app;
}

if (require.main === module) {
  if (process.env.NODE_ENV === 'production' && !(process.env.CORS_ORIGINS || '').trim()) {
    throw new Error('CORS_ORIGINS must contain explicit trusted origins in production');
  }
  const port = Number(process.env.PORT || 3000);
  const app = createApp();
  app.listen(port, '0.0.0.0', () => console.log(`VOIN restricted API listening on port ${port}`));
}

module.exports = { createApp };