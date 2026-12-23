'use strict';

// Deterministic LOCAL protocol model only. Not a production consensus engine.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const VALIDATORS = Object.freeze(['v1', 'v2', 'v3', 'v4']);
const QUORUM = 3; // 2f+1 for n=3f+1, f=1.

function stable(value) {
  if (Array.isArray(value)) return '[' + value.map(stable).join(',') + ']';
  if (value && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + stable(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}
function hash(value) {
  return crypto.createHash('sha256').update(stable(value)).digest('hex');
}
function genesis(chainId) {
  return { height: 0, view: 0, chainId, previousHash: '0'.repeat(64), payload: { type: 'genesis' } };
}
function blockHash(block) {\n  const { height, view, chainId, previousHash, payload } = block;\n  return hash({ height, view, chainId, previousHash, payload });\n}

class LocalBftNetwork {
  constructor({ dataDir, chainId = 'voin-local-testnet-v1' }) {
    if (!dataDir) throw new Error('dataDir is required');
    this.dataDir = dataDir;
    this.chainId = chainId;
    fs.mkdirSync(dataDir, { recursive: true });
    this.keys = Object.fromEntries(VALIDATORS.map(id => [id, crypto.generateKeyPairSync('ed25519')]));
    this.nodes = new Map();
    for (const id of VALIDATORS) this.nodes.set(id, this.loadNode(id));
    this.view = 0;
  }

  nodeDir(id) {
    if (!VALIDATORS.includes(id)) throw new Error('Unknown validator');
    return path.join(this.dataDir, id);
  }
  loadNode(id) {
    const dir = this.nodeDir(id);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, 'commit-log.json');
    const ledger = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [genesis(this.chainId)];
    if (!this.verifyLedger(ledger)) throw new Error('Stored ledger failed verification: ' + id);
    return { id, online: true, ledger };
  }
  persist(node) {
    const dir = this.nodeDir(node.id);
    const target = path.join(dir, 'commit-log.json');
    const temp = target + '.tmp';
    fs.writeFileSync(temp, JSON.stringify(node.ledger, null, 2), { mode: 0o600 });
    fs.renameSync(temp, target);
  }
  verifyLedger(ledger) {
    if (!Array.isArray(ledger) || !ledger.length) return false;
    if (hash(ledger[0]) !== hash(genesis(this.chainId))) return false;
    for (let i = 1; i < ledger.length; i++) {
      const b = ledger[i], prev = ledger[i - 1];
      if (b.height !== prev.height + 1 || b.previousHash !== blockHash(prev) || b.chainId !== this.chainId || b.hash !== blockHash(b)) return false;
    }
    return true;
  }
  setOnline(id, online) { this.nodes.get(id).online = Boolean(online); }
  onlineNodes() { return [...this.nodes.values()].filter(n => n.online); }

  changeView() {
    const voters = this.onlineNodes();
    if (voters.length < QUORUM) throw new Error('View-change requires a quorum of 3 validators');
    this.view += 1;
    return { view: this.view, acknowledgements: voters.slice(0, QUORUM).map(n => n.id) };
  }

  commit(payload) {
    const online = this.onlineNodes();
    if (online.length < QUORUM) throw new Error('Commit refused: fewer than 3 validators online');
    const height = Math.max(...online.map(n => n.ledger.length));
    const base = online.find(n => n.ledger.length === height).ledger;
    if (!this.verifyLedger(base) || online.some(n => n.ledger.length === height && blockHash(n.ledger.at(-1)) !== blockHash(base.at(-1)))) {
      throw new Error('Safety stop: online validators disagree on committed tip');
    }
    const previous = base.at(-1);
    const block = {
      height: previous.height + 1,
      view: this.view,
      chainId: this.chainId,
      previousHash: blockHash(previous),
      payload
    };
    const digest = blockHash(block);
    const votes = online.slice(0, QUORUM).map(n => {
      const signature = crypto.sign(null, Buffer.from(digest), this.keys[n.id].privateKey).toString('base64');
      return { validator: n.id, signature };
    });
    const validVotes = votes.filter(v => crypto.verify(
      null, Buffer.from(digest), this.keys[v.validator].publicKey, Buffer.from(v.signature, 'base64')
    ));
    if (validVotes.length < QUORUM) throw new Error('Commit refused: quorum certificate invalid');
    const committed = { ...block, hash: digest, certificate: validVotes };
    for (const node of online) {
      node.ledger.push(committed);
      this.persist(node);
    }
    return committed;
  }

  restart(id) {
    const node = this.loadNode(id);
    node.online = true;
    this.nodes.set(id, node);
    return node;
  }

  recover(id) {
    const target = this.nodes.get(id);
    if (target.online) throw new Error('Take validator offline before recovery');
    const peers = this.onlineNodes().filter(n => this.verifyLedger(n.ledger));
    const groups = new Map();
    for (const peer of peers) {
      const tip = blockHash(peer.ledger.at(-1));
      groups.set(tip, [...(groups.get(tip) || []), peer]);
    }
    const agreed = [...groups.values()].find(group => group.length >= QUORUM);
    if (!agreed) throw new Error('Recovery refused: no matching quorum of committed history');
    const canonical = agreed[0].ledger;
    target.ledger = JSON.parse(JSON.stringify(canonical));
    this.persist(target);
    target.online = true;
    return target.ledger.length - 1;
  }

  historyHashes(id) { return this.nodes.get(id).ledger.map(blockHash); }
  allOnlineHistoriesEqual() {
    const histories = this.onlineNodes().map(n => this.historyHashes(n.id));
    return histories.every(h => JSON.stringify(h) === JSON.stringify(histories[0]));
  }
}

module.exports = { LocalBftNetwork, VALIDATORS, QUORUM, blockHash };
