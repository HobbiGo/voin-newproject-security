import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { verifyMessage } from './voin-pqc.mjs';
const require=createRequire(import.meta.url); const {ec:EC}=require('elliptic'); const ec=new EC('secp256k1');
const enc=new TextEncoder();
function canonical(v){ if(Array.isArray(v)) return v.map(canonical); if(v&&typeof v==='object') return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])); return v; }
export function migrationBytes(payload){ return enc.encode(JSON.stringify(canonical(payload))); }
const decode=(s,n)=>{if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)) throw new TypeError('Invalid '+n); return new Uint8Array(Buffer.from(s,'base64url'));};
const pqcAddress=pk=>'voinpqc1'+createHash('sha256').update(pk).digest('hex').slice(0,40);
export function createMigrationPayload({legacyPublicKey,newPqcPublicKey,newPqcAddress,chainId,nonce,expiresAt}) {
 if(typeof legacyPublicKey!=='string'||typeof newPqcPublicKey!=='string'||typeof newPqcAddress!=='string'||typeof nonce!=='string'||typeof chainId!=='string'||!Number.isSafeInteger(expiresAt)) throw new TypeError('Invalid migration fields');
 const pk=decode(newPqcPublicKey,'new PQC public key'); if(pqcAddress(pk)!==newPqcAddress) throw new Error('New PQC address does not match public key');
 return Object.freeze({domain:'VOIN-WALLET-MIGRATION-v1',chainId,legacyPublicKey,newPqcPublicKey,newPqcAddress,nonce,expiresAt});
}
/** Testnet proof verifier. Replay storage is in-memory only; production needs an atomic durable consensus state transition. */
export class VoinWalletMigrationVerifier {
 #usedNonces=new Set(); #migratedLegacyKeys=new Set();
 constructor({chainId='voin-testnet-1',clock=()=>Date.now()}={}){this.chainId=chainId;this.clock=clock;}
 verifyAndRecord({payload,legacySignature,pqcSignature}){
  if(!payload||payload.domain!=='VOIN-WALLET-MIGRATION-v1'||payload.chainId!==this.chainId) throw new Error('Invalid migration domain or chain');
  if(typeof payload.nonce!=='string'||payload.nonce.length<16||payload.nonce.length>128) throw new Error('Invalid migration nonce');
  if(!Number.isSafeInteger(payload.expiresAt)||payload.expiresAt<=this.clock()||payload.expiresAt>this.clock()+15*60*1000) throw new Error('Migration challenge expired or exceeds 15-minute window');
  if(this.#usedNonces.has(payload.nonce)||this.#migratedLegacyKeys.has(payload.legacyPublicKey)) throw new Error('Migration replay or legacy key already migrated');
  const legacyKey=ec.keyFromPublic(payload.legacyPublicKey,'hex'); const digest=createHash('sha256').update(migrationBytes(payload)).digest();
  if(!legacyKey.verify(digest,legacySignature)) throw new Error('Legacy ECDSA proof invalid');
  const pqcPk=decode(payload.newPqcPublicKey,'new PQC public key'); const sig=decode(pqcSignature,'PQC migration signature');
  if(pqcAddress(pqcPk)!==payload.newPqcAddress) throw new Error('PQC destination address mismatch');
  let pqcValid=false; try { pqcValid=verifyMessage(sig,migrationBytes(payload),pqcPk); } catch { pqcValid=false; }
  if(!pqcValid) throw new Error('New ML-DSA proof invalid');
  this.#usedNonces.add(payload.nonce); this.#migratedLegacyKeys.add(payload.legacyPublicKey);
  return Object.freeze({verified:true,legacyPublicKey:payload.legacyPublicKey,newAddress:payload.newPqcAddress,chainId:this.chainId});
 }
}