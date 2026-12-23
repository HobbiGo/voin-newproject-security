import { createHash } from 'node:crypto';
import { generateSigningKeyPair, signMessage } from './voin-pqc.mjs';
const encoder = new TextEncoder();
function canonicalize(v) { if (Array.isArray(v)) return v.map(canonicalize); if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map(k => [k, canonicalize(v[k])])); return v; }
export function canonicalTransactionBytes(tx) { return encoder.encode(JSON.stringify(canonicalize(tx))); }
const b64 = b => Buffer.from(b).toString('base64url');
function address(pk) { return 'voinpqc1' + createHash('sha256').update(pk).digest('hex').slice(0,40); }
/** Ephemeral testnet-only wallet; secret key remains in memory. */
export class VoinPqcTestnetWallet {
  #secretKey;
  constructor(kp = generateSigningKeyPair()) { this.#secretKey = kp.secretKey; this.publicKey = b64(kp.publicKey); this.address = address(kp.publicKey); this.algorithm = 'ML-DSA-65'; this.network = 'testnet'; }
  signMigration(payload) {
    if (!payload || payload.domain !== 'VOIN-WALLET-MIGRATION-v1') throw new Error('Invalid migration domain');
    return b64(signMessage(canonicalTransactionBytes(payload), this.#secretKey));
  }
  signTransaction({ recipient, amount, fee, nonce }) {
    if (typeof recipient !== 'string' || !/^voinpqc1[a-f0-9]{40}$/.test(recipient)) throw new TypeError('Invalid PQC testnet recipient');
    for (const [k,v] of Object.entries({amount,fee,nonce})) if (typeof v !== 'string' || !/^(0|[1-9][0-9]{0,29})$/.test(v)) throw new TypeError('Invalid '+k);
    if (BigInt(amount) <= 0n || BigInt(fee) < 0n || BigInt(nonce) < 1n) throw new RangeError('Invalid amount, fee, or nonce');
    const txData = Object.freeze({ version:2, network:'testnet', chainId:'voin-testnet-1', algorithm:'ML-DSA-65', sender:this.address, recipient, amount, fee, nonce });
    return Object.freeze({ txData, publicKey:this.publicKey, signature:b64(signMessage(canonicalTransactionBytes(txData), this.#secretKey)) });
  }
}
export const PQC_TESTNET_PROFILE = Object.freeze({ network:'testnet', chainId:'voin-testnet-1', transactionVersion:2 });