'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { createApp, JWT_ISSUER, JWT_AUDIENCE } = require('../server');

const SECRET = 'test-only-secret-with-at-least-32-bytes-long';
const ALICE = 'voin1' + 'a'.repeat(38);
const BOB = 'voin1' + 'b'.repeat(38);

async function withServer(t, options = {}) {
  const calls = [];
  const node = options.node || {
    async getAccountState(wallet) {
      calls.push(wallet);
      if (wallet === ALICE) return { balance: 500n, nonce: 7n };
      if (wallet === BOB) return { balance: 900n, nonce: 2n };
      return undefined;
    }
  };
  const app = createApp({
    node,
    jwtSecret: SECRET,
    allowedOrigins: options.allowedOrigins || ['https://app.voin.example'],
    rateLimitWindowMs: options.rateLimitWindowMs || 60_000,
    rateLimitMax: options.rateLimitMax || 100
  });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  return { base, calls };
}

function token(wallet = ALICE, overrides = {}) {
  return jwt.sign({ wallet, ...overrides }, SECRET, {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    expiresIn: '5m'
  });
}

test('startup menolak secret JWT yang hilang atau terlalu pendek', () => {
  assert.throws(() => createApp({ node: { getAccountState: async () => null }, jwtSecret: '' }), /minimal 32 byte/);
  assert.throws(() => createApp({ node: { getAccountState: async () => null }, jwtSecret: 'short' }), /minimal 32 byte/);
});

test('health endpoint tidak membocorkan detail runtime', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/health');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-store');
});

test('endpoint privat menolak token yang tidak ada', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/api/balance');
  assert.equal(res.status, 401);
});

test('endpoint privat menolak token rusak, kedaluwarsa, issuer/audience salah', async t => {
  const { base } = await withServer(t);
  const badTokens = [
    'not.a.jwt',
    jwt.sign({ wallet: ALICE }, SECRET, { algorithm: 'HS256', issuer: 'wrong', audience: JWT_AUDIENCE }),
    jwt.sign({ wallet: ALICE }, SECRET, { algorithm: 'HS256', issuer: JWT_ISSUER, audience: 'wrong' }),
    jwt.sign({ wallet: ALICE }, SECRET, { algorithm: 'HS256', issuer: JWT_ISSUER, audience: JWT_AUDIENCE, expiresIn: -60 })
  ];
  for (const value of badTokens) {
    const res = await fetch(base + '/api/balance', { headers: { Authorization: 'Bearer ' + value } });
    assert.equal(res.status, 401);
  }
});

test('balance hanya membaca wallet yang ada di token, mengabaikan wallet query', async t => {
  const { base, calls } = await withServer(t);
  const res = await fetch(base + '/api/balance?wallet=' + encodeURIComponent(BOB), {
    headers: { Authorization: 'Bearer ' + token(ALICE) }
  });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { success: true, wallet: ALICE, balance: '500', nonce: '7' });
  assert.deepEqual(calls, [ALICE]);
});

test('pengguna tidak dapat membaca saldo wallet milik orang lain', async t => {
  const { base, calls } = await withServer(t);
  const res = await fetch(base + '/api/wallets/' + BOB + '/balance', {
    headers: { Authorization: 'Bearer ' + token(ALICE) }
  });
  assert.equal(res.status, 403);
  assert.deepEqual(calls, []);
});

test('wallet pemilik dapat membaca saldo wallet sendiri', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/api/wallets/' + ALICE + '/balance', {
    headers: { Authorization: 'Bearer ' + token(ALICE) }
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).balance, '500');
});

test('CORS mengizinkan origin yang terdaftar dan menolak origin asing', async t => {
  const { base } = await withServer(t);
  const allowed = await fetch(base + '/health', { headers: { Origin: 'https://app.voin.example' } });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.voin.example');

  const denied = await fetch(base + '/health', { headers: { Origin: 'https://attacker.example' } });
  assert.equal(denied.status, 403);
  assert.equal(denied.headers.get('access-control-allow-origin'), null);
});

test('CORS preflight hanya menjawab origin yang diizinkan', async t => {
  const { base } = await withServer(t);
  const allowed = await fetch(base + '/api/balance', { method: 'OPTIONS', headers: { Origin: 'https://app.voin.example', 'Access-Control-Request-Method': 'GET' } });
  assert.equal(allowed.status, 204);
  const denied = await fetch(base + '/api/balance', { method: 'OPTIONS', headers: { Origin: 'https://evil.example', 'Access-Control-Request-Method': 'GET' } });
  assert.equal(denied.status, 403);
});

test('file source, database, dan file rahasia tidak disajikan sebagai static assets', async t => {
  const { base } = await withServer(t);
  for (const path of ['/server.js', '/package.json', '/database.js', '/voin.db', '/.env', '/SECURITY-AUDIT-WALLET.md']) {
    const res = await fetch(base + path);
    assert.equal(res.status, 404, path + ' harus tidak tersedia');
  }
});

test('login PIN demo dinonaktifkan', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin: 'securePin999' })
  });
  assert.equal(res.status, 410);
});

test('transfer server-side ditolak dan tidak pernah mengubah ledger', async t => {
  let transferCalls = 0;
  const node = {
    async getAccountState() { return { balance: 500n, nonce: 7n }; },
    async verifyAndProcessTransaction() { transferCalls += 1; }
  };
  const { base } = await withServer(t, { node });
  const res = await fetch(base + '/api/transfer', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token(ALICE), 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: BOB, amount: '10', fee: '1', nonce: '8' })
  });
  assert.equal(res.status, 410);
  assert.equal(transferCalls, 0);
});

test('transfer tanpa autentikasi ditolak sebelum mencapai handler', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/api/transfer', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient: BOB, amount: '10', fee: '1', nonce: '8' })
  });
  assert.equal(res.status, 401);
});

test('request JSON terlalu besar ditolak', async t => {
  const { base } = await withServer(t);
  const res = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token(ALICE), 'Content-Type': 'application/json' },
    body: JSON.stringify({ message: 'x'.repeat(20_000) })
  });
  assert.equal(res.status, 413);
});

test('rate limit API mengembalikan 429 setelah batas terlampaui', async t => {
  const { base } = await withServer(t, { rateLimitMax: 2 });
  const statuses = [];
  for (let i = 0; i < 3; i++) statuses.push((await fetch(base + '/health')).status);
  // Health is public and intentionally not rate limited; check the API route instead.
  const apiStatuses = [];
  for (let i = 0; i < 3; i++) apiStatuses.push((await fetch(base + '/api/balance')).status);
  assert.deepEqual(apiStatuses, [401, 401, 429]);
});
