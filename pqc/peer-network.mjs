import http from 'node:http';
import https from 'node:https';
import { randomBytes, createHash } from 'node:crypto';
import { verifyMessage } from './voin-pqc.mjs';

const enc = new TextEncoder();
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object'
  ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const bytes = v => enc.encode(JSON.stringify(canonical(v)));
const b64 = v => Buffer.from(v).toString('base64url');
const decode = (s, field = 'base64url value') => {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw new TypeError('Invalid ' + field);
  return new Uint8Array(Buffer.from(s, 'base64url'));
};
const bodyHash = body => createHash('sha256').update(bytes(body)).digest('hex');
const authPayload = ({ sender, method, path, timestamp, nonce, bodyDigest }) =>
  ({ domain: 'VOIN-P2P-AUTH-v1', sender, method, path, timestamp, nonce, bodyDigest });

function readJson(req, limitBytes) {
  return new Promise((resolve, reject) => {
    let data = '', size = 0, settled = false;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > limitBytes && !settled) {
        settled = true;
        reject(Object.assign(new Error('Request too large'), { statusCode: 413 }));
        req.destroy();
      } else if (!settled) data += chunk.toString('utf8');
    });
    req.on('end', () => {
      if (settled) return;
      try { resolve(JSON.parse(data || '{}')); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { statusCode: 400 })); }
    });
    req.on('error', error => { if (!settled) reject(error); });
  });
}
function emit(callback, event) {
  if (typeof callback !== 'function') return;
  try { callback(Object.freeze({ at: new Date().toISOString(), ...event })); } catch { /* telemetry is non-authoritative */ }
}

/**
 * Testnet peer RPC. Remote deployments must terminate TLS/mTLS at a trusted proxy.
 * Replay cache is bounded and process-local; production needs shared durable controls.
 */
export function createPqcPeerServer({
  identity, peers, handlers = {}, maxClockSkewMs = 30_000,
  maxBodyBytes = 1_048_576, maxReplayEntries = 100_000, onSecurityEvent
}) {
  if (!identity || typeof identity.address !== 'string' || !Array.isArray(peers)) throw new TypeError('Identity and peer registry required');
  if (![maxClockSkewMs, maxBodyBytes, maxReplayEntries].every(Number.isSafeInteger) ||
      maxClockSkewMs < 1 || maxBodyBytes < 256 || maxReplayEntries < 1) throw new RangeError('Invalid peer security limits');
  const registry = new Map();
  for (const peer of peers) {
    if (!peer || typeof peer.address !== 'string' || registry.has(peer.address)) throw new Error('Invalid or duplicate peer identity');
    registry.set(peer.address, decode(peer.publicKey, 'peer public key'));
  }
  const replay = new Map();
  const server = http.createServer(async (req, res) => {
    const send = (status, value) => {
      if (res.headersSent || res.destroyed) return;
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(value));
    };
    if (req.method === 'GET' && req.url === '/health') { send(200, { ok: true, network: 'testnet', address: identity.address }); return; }
    if (req.method !== 'POST' || typeof req.url !== 'string' || !/^\/rpc\/v1\/[a-z][a-z0-9-]{0,63}$/.test(req.url)) {
      send(404, { error: 'not found' }); return;
    }
    let sender;
    try {
      const body = await readJson(req, maxBodyBytes), auth = body?.auth, payload = body?.payload;
      if (!auth || !payload || typeof payload !== 'object' || Array.isArray(payload))
        throw Object.assign(new Error(), { securityCode: 'malformed-envelope' });
      sender = auth.sender;
      const publicKey = registry.get(sender);
      if (!publicKey) throw Object.assign(new Error(), { securityCode: 'unknown-peer' });
      if (auth.method !== req.method || auth.path !== req.url || !Number.isSafeInteger(auth.timestamp) ||
          Math.abs(Date.now() - auth.timestamp) > maxClockSkewMs)
        throw Object.assign(new Error(), { securityCode: 'stale-or-mismatched-request' });
      if (typeof auth.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(auth.nonce))
        throw Object.assign(new Error(), { securityCode: 'invalid-nonce' });
      const replayKey = sender + ':' + auth.nonce, now = Date.now();
      for (const [key, expiresAt] of replay) if (expiresAt <= now) replay.delete(key);
      if (replay.has(replayKey)) throw Object.assign(new Error(), { securityCode: 'replay-detected' });
      if (replay.size >= maxReplayEntries) {
        emit(onSecurityEvent, { type: 'replay-cache-capacity', sender, outcome: 'rejected' });
        send(503, { error: 'peer replay protection temporarily unavailable' }); return;
      }
      const signed = authPayload({ sender, method: auth.method, path: auth.path, timestamp: auth.timestamp,
        nonce: auth.nonce, bodyDigest: bodyHash(payload) });
      let valid = false;
      try { valid = verifyMessage(decode(auth.signature, 'peer signature'), bytes(signed), publicKey); } catch { valid = false; }
      if (!valid) throw Object.assign(new Error(), { securityCode: 'invalid-signature' });
      replay.set(replayKey, now + maxClockSkewMs * 2);
      const action = req.url.slice('/rpc/v1/'.length), handler = handlers[action];
      if (typeof handler !== 'function') { send(404, { error: 'unknown RPC' }); return; }
      try { send(200, { ok: true, result: await handler({ sender, payload }) }); }
      catch {
        emit(onSecurityEvent, { type: 'peer-handler-error', sender, action, outcome: 'failed' });
        send(500, { error: 'peer request could not be processed' });
      }
    } catch (error) {
      const status = error.statusCode ?? 401;
      emit(onSecurityEvent, {
        type: error.securityCode === 'replay-detected' ? 'peer-replay-detected' : 'peer-auth-failed',
        code: error.securityCode ?? 'request-rejected', sender, outcome: 'rejected'
      });
      send(status, { error: status === 413 ? 'request too large' : status === 400 ? 'invalid request' : 'unauthorized' });
    }
  });
  return server;
}

export async function sendPqcPeerRequest({ url, identity, action, payload, timeoutMs = 5_000 }) {
  if (!/^[a-z][a-z0-9-]{0,63}$/.test(action)) throw new TypeError('Invalid peer action');
  if (!identity || typeof identity.address !== 'string' || typeof identity.sign !== 'function') throw new TypeError('Signing peer identity required');
  const target = new URL('/rpc/v1/' + action, url);
  if (target.protocol !== 'https:' && !['localhost', '127.0.0.1', '::1'].includes(target.hostname))
    throw new Error('HTTPS is required for non-loopback peers');
  const method = 'POST', timestamp = Date.now(), nonce = randomBytes(16).toString('hex');
  const signed = authPayload({ sender: identity.address, method, path: target.pathname, timestamp, nonce, bodyDigest: bodyHash(payload) });
  const envelope = { auth: { sender: identity.address, method, path: target.pathname, timestamp, nonce,
    signature: b64(identity.sign(bytes(signed))) }, payload };
  const transport = target.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(envelope);
    const req = transport.request(target, { method, headers: { 'content-type': 'application/json',
      'content-length': Buffer.byteLength(data) }, timeout: timeoutMs }, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        let parsed; try { parsed = JSON.parse(raw); } catch { return reject(new Error('Invalid peer response')); }
        if (res.statusCode < 200 || res.statusCode >= 300) return reject(new Error(parsed.error || 'Peer RPC failed'));
        resolve(parsed.result);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Peer RPC timeout')));
    req.on('error', reject); req.end(data);
  });
}
