import { createHash } from 'node:crypto';
import { verifyMessage } from './voin-pqc.mjs';
import { canonicalTransactionBytes } from './wallet-pqc.mjs';
const ADDRESS = /^voinpqc1[a-f0-9]{40}$/;
const decode = (s, field) => { if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw new TypeError('Invalid '+field); return new Uint8Array(Buffer.from(s,'base64url')); };
const address = pk => 'voinpqc1' + createHash('sha256').update(pk).digest('hex').slice(0,40);
export class VoinPqcTestnetValidator {
  #nonces = new Map();
  constructor({chainId='voin-testnet-1'}={}) { this.chainId=chainId; }
  verify(envelope) {
    if (!envelope || typeof envelope !== 'object' || !envelope.txData) throw new TypeError('Transaction envelope required');
    const {txData:tx, publicKey:pkText, signature:sigText}=envelope;
    const fields=['algorithm','amount','chainId','fee','network','nonce','recipient','sender','version'];
    if (Object.keys(tx).sort().join('|') !== [...fields].sort().join('|')) throw new TypeError('Invalid transaction schema');
    if (tx.version!==2 || tx.network!=='testnet' || tx.chainId!==this.chainId || tx.algorithm!=='ML-DSA-65') throw new Error('Wrong version, network, chain, or algorithm');
    if (!ADDRESS.test(tx.sender) || !ADDRESS.test(tx.recipient) || tx.sender===tx.recipient) throw new TypeError('Invalid sender or recipient');
    for (const [k,v] of Object.entries({amount:tx.amount,fee:tx.fee,nonce:tx.nonce})) if (typeof v!=='string' || !/^(0|[1-9][0-9]{0,29})$/.test(v)) throw new TypeError('Invalid '+k);
    if (BigInt(tx.amount)<=0n || BigInt(tx.fee)<0n || BigInt(tx.nonce)<1n) throw new RangeError('Invalid amount, fee, or nonce');
    if (Buffer.byteLength(JSON.stringify(tx),'utf8')>8192) throw new RangeError('Transaction too large');
    const pk=decode(pkText,'public key'), sig=decode(sigText,'signature');
    if (address(pk)!==tx.sender) throw new Error('Sender/public-key mismatch');
    if (!verifyMessage(sig,canonicalTransactionBytes(tx),pk)) throw new Error('Invalid ML-DSA-65 transaction signature');
    return true;
  }
  accept(envelope) { this.verify(envelope); const {sender,nonce}=envelope.txData; const expected=(this.#nonces.get(sender)??0n)+1n; if (BigInt(nonce)!==expected) throw new Error('Invalid nonce; expected '+expected); this.#nonces.set(sender,expected); return {accepted:true,nextNonce:(expected+1n).toString()}; }
}