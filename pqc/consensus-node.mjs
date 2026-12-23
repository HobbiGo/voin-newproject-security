import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { VoinPqcTestnetValidator } from './validator-pqc.mjs';
import { canonicalTransactionBytes } from './wallet-pqc.mjs';
import { generateSigningKeyPair, signMessage, verifyMessage } from './voin-pqc.mjs';
import { verifyBftQC, createBftVote, assertSafeBftProposal } from './bft-rounds.mjs';

const enc = new TextEncoder();
const canonical = v => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canonical(v[k])])) : v;
const bytes = v => enc.encode(JSON.stringify(canonical(v)));
const hash = v => createHash('sha256').update(bytes(v)).digest('hex');
const b64 = v => Buffer.from(v).toString('base64url');
const unb64 = (v, field) => {
  if (typeof v !== 'string' || !/^[A-Za-z0-9_-]+$/.test(v)) throw new TypeError('Invalid ' + field);
  return new Uint8Array(Buffer.from(v, 'base64url'));
};
const addressOf = pk => 'voinpqc1' + createHash('sha256').update(pk).digest('hex').slice(0, 40);
const ZERO_HASH = '0'.repeat(64);
const clone = v => structuredClone(v);

/** Create a validator identity for isolated testnet experiments. Protect secretKey outside this module. */
export function createPqcTestnetValidatorIdentity() {
  const kp = generateSigningKeyPair();
  return Object.freeze({ address: addressOf(kp.publicKey), publicKey: b64(kp.publicKey), secretKey: b64(kp.secretKey) });
}

/** Sign a block proposal. Validator secret keys must never be sent to a node. */
export function signPqcTestnetBlock(proposal, identity) {
  if (!identity || typeof identity.secretKey !== 'string') throw new TypeError('Validator identity required');
  const digest = hash(proposal);
  const vote = { domain: 'VOIN-PQC-BLOCK-VOTE-v1', chainId: proposal.chainId, height: proposal.height, proposalHash: digest, validatorAddress: identity.address };
  return { validatorAddress: identity.address, signature: b64(signMessage(bytes(vote), unb64(identity.secretKey, 'validator secret key'))) };
}

/** Sign a round/phase vote for the exact proposal using a local testnet validator identity. */
export function signPqcTestnetBftVote({ proposal, round, phase = 'precommit', identity }) {
  if (!proposal || typeof proposal !== 'object' || !identity || typeof identity.secretKey !== 'string') {
    throw new TypeError('Proposal and local validator identity required');
  }
  return createBftVote({
    chainId: proposal.chainId, height: proposal.height, round, phase,
    blockHash: hash(proposal),
    identity: {
      address: identity.address,
      sign: message => signMessage(message, unb64(identity.secretKey, 'validator secret key'))
    }
  });
}

/**
 * Durable, single-writer testnet node prototype.
 * Atomic rename protects snapshot replacement from partial writes, but this is NOT
 * a distributed database, multi-process lock, production node, or production BFT consensus.
 */
export class VoinPqcPersistentTestnetNode {
  #balances = new Map();
  #nonces = new Map();
  #mempool = new Map();
  #blocks = [];
  #validator;
  #validators;
  #validatorSetHash;
  #filePath;
  #repository;

  static async open({ filePath, chainId = 'voin-testnet-1', validators, repository }) {
    if (!repository && (typeof filePath !== 'string' || !filePath)) throw new TypeError('filePath or testnet repository required');
    if (!Array.isArray(validators) || validators.length < 4) throw new RangeError('At least four testnet validators are required');
    const node = new VoinPqcPersistentTestnetNode(filePath, chainId, validators, repository);
    await node.#load();
    return node;
  }

  constructor(filePath, chainId, validators, repository) {
    this.#filePath = filePath ? path.resolve(filePath) : null;
    this.#repository = repository ?? null;
    this.chainId = chainId;
    this.#validator = new VoinPqcTestnetValidator({ chainId });
    this.#validators = new Map();
    for (const item of validators) {
      const pk = unb64(item.publicKey, 'validator public key');
      if (addressOf(pk) !== item.address || this.#validators.has(item.address)) throw new Error('Invalid or duplicate validator identity');
      this.#validators.set(item.address, pk);
    }
    this.#validatorSetHash = hash([...this.#validators].map(([address, pk]) => ({ address, publicKey: b64(pk) })).sort((a,b) => a.address.localeCompare(b.address)));
  }

  get quorum() { return Math.floor((this.#validators.size * 2) / 3) + 1; }
  getBalance(address) { return this.#balances.get(address) ?? 0n; }
  getNonce(address) { return this.#nonces.get(address) ?? 0n; }
  getMempool() { return [...this.#mempool.values()].map(clone); }
  getBlocks() { return this.#blocks.map(clone); }

  async #load() {
    if (this.#repository) {
      await this.#repository.bindValidatorSet(this.#validatorSetHash);
      const state = await this.#repository.loadState();
      this.#balances = new Map(state.balances.map(([k,v]) => [k, BigInt(v)]));
      this.#nonces = new Map(state.nonces.map(([k,v]) => [k, BigInt(v)]));
      this.#mempool = new Map(state.mempool.map(item => [item.id, item]));
      this.#blocks = state.blocks;
      return;
    }
    await fs.mkdir(path.dirname(this.#filePath), { recursive: true });
    let raw;
    try { raw = await fs.readFile(this.#filePath, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') { await this.#persist(); return; } throw error; }
    const state = JSON.parse(raw);
    if (state.schemaVersion !== 1 || state.chainId !== this.chainId || state.validatorSetHash !== this.#validatorSetHash) throw new Error('Persistent state profile mismatch');
    this.#balances = new Map(state.balances.map(([k,v]) => [k, BigInt(v)]));
    this.#nonces = new Map(state.nonces.map(([k,v]) => [k, BigInt(v)]));
    this.#mempool = new Map(state.mempool.map(item => [item.id, item]));
    this.#blocks = state.blocks;
  }

  async #persist(overrides = {}) {
    const snapshot = {
      schemaVersion: 1, chainId: this.chainId, validatorSetHash: this.#validatorSetHash,
      balances: [...(overrides.balances ?? this.#balances)].map(([k,v]) => [k, v.toString()]),
      nonces: [...(overrides.nonces ?? this.#nonces)].map(([k,v]) => [k, v.toString()]),
      mempool: [...(overrides.mempool ?? this.#mempool).values()],
      blocks: overrides.blocks ?? this.#blocks,
    };
    const temp = this.#filePath + '.' + process.pid + '.tmp';
    const handle = await fs.open(temp, 'w', 0o600);
    try { await handle.writeFile(JSON.stringify(snapshot)); await handle.sync(); }
    finally { await handle.close(); }
    await fs.rename(temp, this.#filePath);
    const dir = await fs.open(path.dirname(this.#filePath), 'r');
    try { await dir.sync(); } finally { await dir.close(); }
  }

  async fundTestnetAccount(address, amount) {
    if (!/^voinpqc1[a-f0-9]{40}$/.test(address) || typeof amount !== 'bigint' || amount <= 0n) throw new TypeError('Invalid testnet faucet input');
    const balances = new Map(this.#balances);
    balances.set(address, (balances.get(address) ?? 0n) + amount);
    if (this.#repository) await this.#repository.setTestnetAccount({ address, balance: balances.get(address), nonce: this.#nonces.get(address) ?? 0n });
    else await this.#persist({ balances });
    this.#balances = balances;
  }

  async submitTransaction(envelope) {
    this.#validator.verify(envelope);
    const tx = envelope.txData;
    const id = hash({ txData: tx, publicKey: envelope.publicKey, signature: envelope.signature });
    if (this.#mempool.has(id) || this.#blocks.some(b => b.transactions.some(t => t.id === id))) throw new Error('Duplicate transaction');
    const pending = [...this.#mempool.values()].filter(t => t.txData.sender === tx.sender);
    const expected = this.getNonce(tx.sender) + BigInt(pending.length) + 1n;
    if (BigInt(tx.nonce) !== expected) throw new Error('Invalid pending nonce; expected ' + expected);
    const pendingCost = pending.reduce((sum,t) => sum + BigInt(t.txData.amount) + BigInt(t.txData.fee), 0n);
    if (this.getBalance(tx.sender) - pendingCost < BigInt(tx.amount) + BigInt(tx.fee)) throw new Error('Insufficient testnet balance');
    const mempool = new Map(this.#mempool);
    mempool.set(id, { id, envelope: clone(envelope), txData: clone(tx) });
    if (this.#repository) await this.#repository.admitTransaction({ id, envelope: clone(envelope), txData: clone(tx) });
    else await this.#persist({ mempool });
    this.#mempool = mempool;
    return { accepted: true, id };
  }

  createProposal({ maxTransactions = 100 } = {}) {
    if (!Number.isInteger(maxTransactions) || maxTransactions < 1 || maxTransactions > 1000) throw new RangeError('Invalid block transaction limit');
    const previous = this.#blocks.at(-1);
    return {
      version: 2, chainId: this.chainId, height: this.#blocks.length + 1,
      previousHash: previous?.hash ?? ZERO_HASH, validatorSetHash: this.#validatorSetHash,
      transactions: [...this.#mempool.values()].slice(0, maxTransactions).map(clone),
    };
  }

  async commitBlock(proposal, certificate) {
    if (Array.isArray(certificate)) throw new Error('Legacy vote arrays cannot finalize blocks; a verified BFT precommit QC is required');
    if (!proposal || proposal.version !== 2 || proposal.chainId !== this.chainId ||
        proposal.validatorSetHash !== this.#validatorSetHash || !Array.isArray(proposal.transactions) ||
        !certificate || typeof certificate !== 'object' || Array.isArray(certificate)) {
      throw new Error('Invalid block proposal or finality certificate');
    }
    const previous = this.#blocks.at(-1);
    if (proposal.height !== this.#blocks.length + 1 ||
        proposal.previousHash !== (previous?.hash ?? ZERO_HASH)) {
      throw new Error('Invalid block height or parent');
    }

    const proposalDigest = hash(proposal);
    const committee = [...this.#validators].map(([address, publicKey]) => ({ address, publicKey: b64(publicKey) }));
    if (certificate.type !== 'VOIN-BFT-QC-v1') {
      throw new Error('Only a verified VOIN BFT precommit QC may finalize a block');
    }
    const verified = verifyBftQC({ qc: certificate, committee });
    if (verified.phase !== 'precommit' || verified.chainId !== this.chainId ||
        verified.height !== proposal.height || verified.blockHash !== proposalDigest) {
      throw new Error('BFT precommit QC does not certify this exact proposal');
    }
    if (verified.round > 0) {
      if (!certificate.viewChangeCertificate) throw new Error('A certified view-change is required for rounds above zero');
      assertSafeBftProposal({
        proposal: { chainId: this.chainId, height: proposal.height, round: verified.round, blockHash: proposalDigest },
        viewChangeCertificate: certificate.viewChangeCertificate,
        committee
      });
    }
    const certificateVotes = certificate.votes;
    const verifiedRound = verified.round;
    const certificateType = certificate.type;

    const balances = new Map(this.#balances), nonces = new Map(this.#nonces), seenTx = new Set();
    for (const item of proposal.transactions) {
      this.#validator.verify(item.envelope);
      const tx = item.envelope.txData;
      const id = hash({ txData: tx, publicKey: item.envelope.publicKey, signature: item.envelope.signature });
      if (id !== item.id || seenTx.has(id) || !this.#mempool.has(id)) throw new Error('Invalid, duplicate, or unadmitted block transaction');
      seenTx.add(id);
      const expected = (nonces.get(tx.sender) ?? 0n) + 1n;
      if (BigInt(tx.nonce) !== expected) throw new Error('Block nonce invalid');
      const amount = BigInt(tx.amount), fee = BigInt(tx.fee), balance = balances.get(tx.sender) ?? 0n;
      if (balance < amount + fee) throw new Error('Block spends unavailable testnet balance');
      balances.set(tx.sender, balance - amount - fee);
      balances.set(tx.recipient, (balances.get(tx.recipient) ?? 0n) + amount);
      nonces.set(tx.sender, expected);
    }
    const block = {
      ...clone(proposal), votes: clone(certificateVotes),
      finalityCertificate: { type: certificateType, round: verifiedRound },
      ...(certificate.viewChangeCertificate ? { viewChangeCertificate: clone(certificate.viewChangeCertificate) } : {}),
      hash: proposalDigest
    };
    const mempool = new Map(this.#mempool);
    for (const id of seenTx) mempool.delete(id);
    const blocks = [...this.#blocks, block];
    if (this.#repository) {
      await this.#repository.commitBlock({
        block, proposal, transactions: proposal.transactions, balances, nonces,
        mempoolIds: [...seenTx], certificate
      });
    } else {
      await this.#persist({ balances, nonces, mempool, blocks });
    }
    this.#balances = balances; this.#nonces = nonces; this.#mempool = mempool; this.#blocks = blocks;
    return {
      committed: true, height: block.height, hash: block.hash,
      votes: certificateVotes.length, quorum: this.quorum, finalized: true,
      certificateType, round: verifiedRound
    };
  }
}
