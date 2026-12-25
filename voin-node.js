'use strict';
const { ec, canonicalizeAndHash } = require('./crypto-utils');
const { validateTransactionStructure, validateSignatureFormat } = require('./validator');
const defaultDb = require('./database');

class VoinNode {
  #totalFeesCollected = 0n;

  constructor(chainId = 'voin-testnet-alpha', database = defaultDb) {
    if (typeof chainId !== 'string' || !chainId.trim()) throw new Error('[Node Init] chainId tidak valid.');
    this.chainId = chainId;
    this.db = database;
  }

  async setAccountState(publicKey, balance, nonce) {
    await this.db.saveAccount(publicKey, balance, nonce);
  }

  async getAccountState(publicKey) {
    return this.db.getAccount(publicKey);
  }

  getCollectedFees() { return this.#totalFeesCollected; }

  async verifyAndProcessTransaction(signedTransaction) {
    if (!signedTransaction || typeof signedTransaction !== 'object' || Array.isArray(signedTransaction)) {
      throw new Error('[Node Reject] Paket transaksi kosong atau tidak valid.');
    }
    const { txData, publicKey, signature } = signedTransaction;

    try {
      validateTransactionStructure(txData);
      validateSignatureFormat(signature, publicKey);
    } catch (err) { throw new Error(`[Node Reject] ${err.message}`); }

    if (txData.chainId !== this.chainId) throw new Error('[Node Reject] Chain ID tidak cocok!');
    if (txData.sender !== publicKey) throw new Error('[Node Reject] Spoofing terdeteksi!');

    const key = ec.keyFromPublic(publicKey, 'hex');
    const { txHash } = canonicalizeAndHash(txData);
    let valid = false;
    try { valid = key.verify(txHash, signature); }
    catch { throw new Error('[Node Reject] Proses verifikasi kriptografi gagal.'); }
    if (!valid) throw new Error('[Node Reject] Tanda tangan kriptografi tidak sah!');

    const amount = BigInt(txData.amount);
    const fee = BigInt(txData.fee);
    const nonce = BigInt(txData.nonce);

    await this.db.applyTransfer({
      sender: publicKey,
      recipient: txData.recipient,
      amount,
      fee,
      nonce
    });
    this.#totalFeesCollected += fee;
    return true;
  }
}

module.exports = VoinNode;
