import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { generateSigningKeyPair, signMessage } from '../pqc/voin-pqc.mjs';
import { createPqcPeerServer } from '../pqc/peer-network.mjs';

const enc = new TextEncoder();
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const bytes = v => enc.encode(JSON.stringify(canonical(v)));
const b64 = v => Buffer.from(v).toString('base64url');
const address = pk => 'voinpqc1' + createHash('sha256').update(pk).digest('hex').slice(0, 40);

async function withServer(fn, options = {}) {
  const kp = generateSigningKeyPair();
  const peer = { address: address(kp.publicKey), publicKey: b64(kp.publicKey) };
  const events = [], calls = [];
  const server = createPqcPeerServer({
    identity: { address: 'local-validator' }, peers: [peer],
    handlers: { status: async ({ sender, payload }) => { calls.push({ sender, payload }); return { height: 7 }; } },
    onSecurityEvent: event => events.push(event), ...options
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await fn({ server, peer, kp, events, calls, url: 'http://127.0.0.1:' + server.address().port }); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
function signedEnvelope(peer, kp, payload, nonce = 'a'.repeat(32)) {
  const timestamp = Date.now(), method = 'POST', path = '/rpc/v1/status';
  const bodyDigest = createHash('sha256').update(bytes(payload)).digest('hex');
  const signed = { domain: 'VOIN-P2P-AUTH-v1', sender: peer.address, method, path, timestamp, nonce, bodyDigest };
  return { auth: { sender: peer.address, method, path, timestamp, nonce,
    signature: b64(signMessage(bytes(signed), kp.secretKey)) }, payload };
}
function post(url, envelope) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(envelope), req = http.request(url + '/rpc/v1/status', {
      method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }
    }, res => {
      let raw = ''; res.on('data', chunk => raw += chunk);
      res.on('end', () => resolve({ status: res.statusCode, body: JSON.parse(raw) }));
    });
    req.on('error', reject); req.end(data);
  });
}

test('accepts a correctly signed request and rejects reuse of its nonce', async () => {
  await withServer(async ({ url, peer, kp, events, calls }) => {
    const envelope = signedEnvelope(peer, kp, { command: 'status' });
    const first = await post(url, envelope);
    assert.equal(first.status, 200);
    assert.deepEqual(first.body.result, { height: 7 });
    const second = await post(url, envelope);
    assert.equal(second.status, 401);
    assert.equal(calls.length, 1);
    assert.ok(events.some(event => event.type === 'peer-replay-detected'));
  });
});

test('rejects a payload changed after signing', async () => {
  await withServer(async ({ url, peer, kp, calls, events }) => {
    const envelope = signedEnvelope(peer, kp, { command: 'status' });
    envelope.payload.command = 'altered';
    const result = await post(url, envelope);
    assert.equal(result.status, 401);
    assert.equal(calls.length, 0);
    assert.ok(events.some(event => event.code === 'invalid-signature'));
  });
});

test('rejects duplicate validator identities in the peer registry', async () => {
  const kp = generateSigningKeyPair(), peer = { address: address(kp.publicKey), publicKey: b64(kp.publicKey) };
  assert.throws(() => createPqcPeerServer({
    identity: { address: 'local-validator' }, peers: [peer, peer]
  }), /duplicate peer identity/);
});

test('fails closed when the bounded replay cache is full', async () => {
  await withServer(async ({ url, peer, kp, events }) => {
    const first = await post(url, signedEnvelope(peer, kp, { command: 'one' }, '1'.repeat(32)));
    assert.equal(first.status, 200);
    const second = await post(url, signedEnvelope(peer, kp, { command: 'two' }, '2'.repeat(32)));
    assert.equal(second.status, 503);
    assert.ok(events.some(event => event.type === 'replay-cache-capacity'));
  }, { maxReplayEntries: 1 });
});
