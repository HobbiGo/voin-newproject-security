import { createHash } from 'node:crypto';
const digest=s=>createHash('sha256').update(s).digest('hex');
/** Deterministic testnet committee selection from an externally agreed seed and registry snapshot. */
export function selectValidatorCommittee({ seed, height, validators, committeeSize }) {
  if(typeof seed!=='string' || !seed || !Number.isSafeInteger(height) || height<1) throw new TypeError('Invalid election seed or height');
  if(!Array.isArray(validators) || validators.length<4) throw new RangeError('At least four registered validators required');
  const unique=new Map();
  for(const v of validators){ if(!v || typeof v.address!=='string' || typeof v.publicKey!=='string' || unique.has(v.address)) throw new Error('Invalid or duplicate validator registry entry'); unique.set(v.address,v); }
  const size=committeeSize ?? unique.size;
  if(!Number.isInteger(size) || size<4 || size>unique.size) throw new RangeError('Invalid committee size');
  return [...unique.values()].map(v=>({ ...v, rank:digest('VOIN-COMMITTEE-v1|'+seed+'|'+height+'|'+v.address) }))
    .sort((a,b)=>a.rank.localeCompare(b.rank)).slice(0,size).map(({address,publicKey})=>({address,publicKey}));
}
export function selectRoundLeader({ seed, height, round, committee }) {
  if(typeof seed!=='string' || !Number.isSafeInteger(height) || height<1 || !Number.isSafeInteger(round) || round<0 || !Array.isArray(committee) || committee.length<4) throw new TypeError('Invalid leader selection inputs');
  const sorted=[...committee].sort((a,b)=>a.address.localeCompare(b.address));
  const start=Number.parseInt(digest('VOIN-LEADER-v1|'+seed+'|'+height).slice(0,8),16)%sorted.length;
  return sorted[(start+round)%sorted.length];
}
export const validatorQuorum = count => { if(!Number.isInteger(count)||count<4) throw new RangeError('At least four validators required'); return Math.floor(2*count/3)+1; };
