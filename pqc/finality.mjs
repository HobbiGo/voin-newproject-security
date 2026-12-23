import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { verifyMessage } from './voin-pqc.mjs';
const enc=new TextEncoder(), canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const bytes=v=>enc.encode(JSON.stringify(canonical(v))), hash=v=>createHash('sha256').update(bytes(v)).digest('hex');
const decode=s=>{if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s))throw new TypeError('Invalid base64url');return new Uint8Array(Buffer.from(s,'base64url'));};
export const proposalHash=proposal=>hash(proposal);
export function finalityVotePayload({chainId,height,round,blockHash,validatorAddress}) {
  if(typeof chainId!=='string'||!Number.isSafeInteger(height)||height<1||!Number.isSafeInteger(round)||round<0||!/^[a-f0-9]{64}$/.test(blockHash)||typeof validatorAddress!=='string') throw new TypeError('Invalid finality vote fields');
  return {domain:'VOIN-PQC-FINALITY-v1',chainId,height,round,blockHash,validatorAddress};
}
/** Durable anti-double-vote journal; a production signer must use a transactional/HSM-backed monotonic store. */
export class ValidatorVoteJournal {
  #votes=new Map(); #file;
  static async open(filePath){const j=new ValidatorVoteJournal(filePath);await j.#load();return j;}
  constructor(filePath){if(!filePath)throw new TypeError('filePath required');this.#file=filePath;}
  async #load(){try{const data=JSON.parse(await fs.readFile(this.#file,'utf8'));for(const v of data.votes??[])this.#votes.set(v.key,v.blockHash);}catch(e){if(e.code!=='ENOENT')throw e;}}
  async record({height,round,blockHash}) {
    if(!Number.isSafeInteger(height)||height<1||!Number.isSafeInteger(round)||round<0||!/^[a-f0-9]{64}$/.test(blockHash))throw new TypeError('Invalid vote journal entry');
    const key=height+':'+round, prior=this.#votes.get(key);
    if(prior && prior!==blockHash)throw new Error('Double-vote prevented for height/round');
    if(prior===blockHash)return false;
    const next=new Map(this.#votes);next.set(key,blockHash);
    await fs.mkdir(path.dirname(path.resolve(this.#file)),{recursive:true});
    const tmp=this.#file+'.'+process.pid+'.tmp', h=await fs.open(tmp,'w',0o600);
    try{await h.writeFile(JSON.stringify({version:1,votes:[...next].map(([key,blockHash])=>({key,blockHash}))}));await h.sync();}finally{await h.close();}
    await fs.rename(tmp,this.#file);this.#votes=next;return true;
  }
}
export async function signFinalityVote({proposal,round,identity,journal}) {
  const blockHash=proposalHash(proposal), height=proposal.height;
  await journal.record({height,round,blockHash});
  const payload=finalityVotePayload({chainId:proposal.chainId,height,round,blockHash,validatorAddress:identity.address});
  return {validatorAddress:identity.address,chainId:proposal.chainId,height,round,blockHash,signature:Buffer.from(identity.sign(bytes(payload))).toString('base64url')};
}
export function verifyFinalityCertificate({proposal,round,votes,committee}) {
  if(!Array.isArray(votes)||!Array.isArray(committee))throw new TypeError('Votes and committee required');
  const registry=new Map(committee.map(v=>[v.address,decode(v.publicKey)])), seen=new Set(), blockHash=proposalHash(proposal);
  for(const vote of votes){
    const pk=registry.get(vote.validatorAddress);
    if(!pk||seen.has(vote.validatorAddress)||vote.chainId!==proposal.chainId||vote.height!==proposal.height||vote.round!==round||vote.blockHash!==blockHash)throw new Error('Invalid or duplicate finality vote');
    let ok=false;try{ok=verifyMessage(decode(vote.signature),bytes(finalityVotePayload({chainId:vote.chainId,height:vote.height,round:vote.round,blockHash:vote.blockHash,validatorAddress:vote.validatorAddress})),pk);}catch{}
    if(!ok)throw new Error('Invalid finality signature');seen.add(vote.validatorAddress);
  }
  const quorum=Math.floor(2*committee.length/3)+1;
  if(seen.size<quorum)throw new Error('Finality quorum not reached');
  return Object.freeze({finalized:true,chainId:proposal.chainId,height:proposal.height,round,blockHash,signatures:seen.size,quorum});
}
