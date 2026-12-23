import { createHash } from 'node:crypto';
import { VoinPqcTestnetValidator } from './validator-pqc.mjs';
import { canonicalTransactionBytes } from './wallet-pqc.mjs';
const hex=b=>Buffer.from(b).toString('hex');
function canonical(v){if(Array.isArray(v))return v.map(canonical);if(v&&typeof v==='object')return Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])]));return v;}
function hash(value){return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');}
/** In-memory testnet execution harness. Not a production consensus implementation. */
export class VoinPqcTestnetChain {
 #balances=new Map(); #nonces=new Map(); #mempool=new Map(); #blocks=[]; #validator;
 constructor({chainId='voin-testnet-1'}={}){this.chainId=chainId;this.#validator=new VoinPqcTestnetValidator({chainId});}
 fundTestnetAccount(address,amount){if(!/^voinpqc1[a-f0-9]{40}$/.test(address)||typeof amount!=='bigint'||amount<=0n)throw new TypeError('Invalid testnet faucet input');this.#balances.set(address,(this.#balances.get(address)??0n)+amount);}
 getBalance(address){return this.#balances.get(address)??0n;}
 getNonce(address){return this.#nonces.get(address)??0n;}
 getMempool(){return [...this.#mempool.values()];}
 getBlocks(){return this.#blocks.map(b=>structuredClone(b));}
 submitTransaction(envelope){
  this.#validator.verify(envelope); const tx=envelope.txData; const id=hash({txData:tx,publicKey:envelope.publicKey,signature:envelope.signature});
  if(this.#mempool.has(id)||this.#blocks.some(b=>b.transactions.some(t=>t.id===id)))throw new Error('Duplicate transaction');
  const pending=[...this.#mempool.values()].filter(t=>t.txData.sender===tx.sender).length;
  const expected=this.getNonce(tx.sender)+BigInt(pending)+1n;
  if(BigInt(tx.nonce)!==expected)throw new Error('Invalid pending nonce; expected '+expected);
  const pendingCost=[...this.#mempool.values()].filter(t=>t.txData.sender===tx.sender).reduce((sum,t)=>sum+BigInt(t.txData.amount)+BigInt(t.txData.fee),0n);
  if(this.getBalance(tx.sender)-pendingCost<BigInt(tx.amount)+BigInt(tx.fee))throw new Error('Insufficient testnet balance');
  const entry=Object.freeze({id,envelope:structuredClone(envelope),txData:structuredClone(tx)});this.#mempool.set(id,entry);return {accepted:true,id};
 }
 proposeBlock({maxTransactions=100}={}){if(!Number.isInteger(maxTransactions)||maxTransactions<1||maxTransactions>1000)throw new RangeError('Invalid block transaction limit');const transactions=[...this.#mempool.values()].slice(0,maxTransactions);const previous=this.#blocks.at(-1);const body={version:2,chainId:this.chainId,height:this.#blocks.length+1,previousHash:previous?.hash??'0'.repeat(64),transactions};return Object.freeze({...body,hash:hash(body)});}
 applyBlock(block){
  if(!block||block.version!==2||block.chainId!==this.chainId||!Array.isArray(block.transactions))throw new Error('Invalid block envelope');
  const previous=this.#blocks.at(-1);if(block.height!==this.#blocks.length+1||block.previousHash!==(previous?.hash??'0'.repeat(64)))throw new Error('Invalid block height or parent');
  const {hash:claimed,...body}=block;if(hash(body)!==claimed)throw new Error('Block hash mismatch');
  const balances=new Map(this.#balances),nonces=new Map(this.#nonces);const seen=new Set();
  for(const item of block.transactions){const {envelope,id}=item;this.#validator.verify(envelope);const tx=envelope.txData;const actual=hash({txData:tx,publicKey:envelope.publicKey,signature:envelope.signature});if(id!==actual||seen.has(id))throw new Error('Invalid or duplicate block transaction');seen.add(id);
   const expected=(nonces.get(tx.sender)??0n)+1n;if(BigInt(tx.nonce)!==expected)throw new Error('Block nonce invalid');const amount=BigInt(tx.amount),fee=BigInt(tx.fee),balance=balances.get(tx.sender)??0n;if(balance<amount+fee)throw new Error('Block spends unavailable testnet balance');
   balances.set(tx.sender,balance-amount-fee);balances.set(tx.recipient,(balances.get(tx.recipient)??0n)+amount);nonces.set(tx.sender,expected);
  }
  this.#balances=balances;this.#nonces=nonces;this.#blocks.push(structuredClone(block));for(const item of block.transactions)this.#mempool.delete(item.id);return {applied:true,height:block.height,hash:block.hash};
 }
}