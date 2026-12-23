import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
const require=createRequire(import.meta.url);
const VoinNode=require('../voin-node.js');
import { createValidatorKeystore, openValidatorKeystore } from '../pqc/validator-keystore.mjs';
import { selectValidatorCommittee, selectRoundLeader, validatorQuorum } from '../pqc/validator-selection.mjs';
import { signFinalityVote, ValidatorVoteJournal, verifyFinalityCertificate } from '../pqc/finality.mjs';
import { createPqcPeerServer, sendPqcPeerRequest } from '../pqc/peer-network.mjs';
import { VoinPqcPersistentTestnetNode } from '../pqc/consensus-node.mjs';
import { createBftVote, assembleBftQC } from '../pqc/bft-rounds.mjs';
import { VoinPqcTestnetWallet } from '../pqc/wallet-pqc.mjs';

const passphrase='testnet-only-passphrase-with-adequate-length';
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const proposalHash=proposal=>createHash('sha256').update(JSON.stringify(canonical(proposal))).digest('hex');
async function temp(t){const d=await mkdtemp(path.join(os.tmpdir(),'voin-distributed-'));t.after(()=>rm(d,{recursive:true,force:true}));return d;}
async function makeIdentity(dir,name){const file=path.join(dir,name+'.json');const created=await createValidatorKeystore({filePath:file,passphrase});return {created,identity:await openValidatorKeystore({filePath:file,passphrase})};}

test('encrypted validator keystore signs locally and rejects wrong passphrase',async t=>{
 const dir=await temp(t), {created,identity}=await makeIdentity(dir,'validator');
 assert.equal(identity.address,created.address);
 assert.equal(typeof identity.sign,'function');
 await assert.rejects(openValidatorKeystore({filePath:created.filePath,passphrase:'wrong-passphrase-which-is-long-enough'}));
});

test('committee and round leader selection are deterministic and quorum is 2f+1',async t=>{
 const dir=await temp(t), entries=[];
 for(let i=0;i<5;i++){const x=await makeIdentity(dir,'v'+i);entries.push({address:x.identity.address,publicKey:x.created.publicKey});}
 const a=selectValidatorCommittee({seed:'testnet-seed',height:9,validators:entries,committeeSize:4});
 const b=selectValidatorCommittee({seed:'testnet-seed',height:9,validators:[...entries].reverse(),committeeSize:4});
 assert.deepEqual(a,b);
 assert.equal(selectRoundLeader({seed:'testnet-seed',height:9,round:0,committee:a}).address,selectRoundLeader({seed:'testnet-seed',height:9,round:0,committee:a}).address);
 assert.equal(validatorQuorum(4),3);
});

test('finality certificate needs quorum and vote journal prevents equivocation after restart',async t=>{
 const dir=await temp(t), signers=[];
 for(let i=0;i<4;i++){const x=await makeIdentity(dir,'v'+i);signers.push({created:x.created,identity:x.identity,journal:await ValidatorVoteJournal.open(path.join(dir,'journal-'+i+'.json'))});}
 const committee=signers.map(x=>({address:x.identity.address,publicKey:x.created.publicKey}));
 const proposal={version:2,chainId:'voin-testnet-1',height:1,previousHash:'0'.repeat(64),transactions:[]};
 const votes=await Promise.all(signers.slice(0,3).map(x=>signFinalityVote({proposal,round:0,identity:x.identity,journal:x.journal})));
 assert.equal(verifyFinalityCertificate({proposal,round:0,votes,committee}).finalized,true);
 assert.throws(()=>verifyFinalityCertificate({proposal,round:0,votes:votes.slice(0,2),committee}),/quorum/);
 const other={...proposal,transactions:[{id:'different'}]};
 await assert.rejects(signFinalityVote({proposal:other,round:0,identity:signers[0].identity,journal:await ValidatorVoteJournal.open(path.join(dir,'journal-0.json'))}),/Double-vote/);
});

test('peer RPC authenticates registered validator and routes a message',async t=>{
 const dir=await temp(t), sender=await makeIdentity(dir,'sender'), receiver=await makeIdentity(dir,'receiver');
 const server=createPqcPeerServer({identity:receiver.identity,peers:[{address:sender.identity.address,publicKey:sender.created.publicKey}],handlers:{ping:async({sender,payload})=>({from:sender,echo:payload.value})}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const result=await sendPqcPeerRequest({url:'http://127.0.0.1:'+server.address().port,identity:sender.identity,action:'ping',payload:{value:'hello'}});
 assert.deepEqual(result,{from:sender.identity.address,echo:'hello'});
});

test('persistent testnet node commits block only with verified PQC finality certificate',async t=>{
 const dir=await temp(t), signers=[];
 for(let i=0;i<4;i++){const x=await makeIdentity(dir,'validator-'+i);signers.push({created:x.created,identity:x.identity,journal:await ValidatorVoteJournal.open(path.join(dir,'vote-'+i+'.json'))});}
 const validators=signers.map(x=>({address:x.identity.address,publicKey:x.created.publicKey}));
 const node=await VoinPqcPersistentTestnetNode.open({filePath:path.join(dir,'state.json'),validators});
 const sender=new VoinPqcTestnetWallet(), recipient=new VoinPqcTestnetWallet();
 await node.fundTestnetAccount(sender.address,500n);
 await node.submitTransaction(sender.signTransaction({recipient:recipient.address,amount:'40',fee:'1',nonce:'1'}));
 const proposal=node.createProposal();
 const blockHash=proposalHash(proposal);
 const votes=signers.slice(0,3).map(x=>createBftVote({
  chainId:proposal.chainId,height:proposal.height,round:0,phase:'precommit',blockHash,identity:x.identity
 }));
 const certificate=assembleBftQC({votes,committee:validators});
 const result=await node.commitBlock(proposal,certificate);
 assert.equal(result.finalized,true);
 assert.equal(node.getBalance(sender.address),459n);
 assert.equal(node.getBalance(recipient.address),40n);
});

test('existing VOIN node entry point opens PQC engine only on testnet chain ID',async t=>{
 const dir=await temp(t), x=await makeIdentity(dir,'node-validator');
 const node=new VoinNode('voin-mainnet-1');
 await assert.rejects(node.openPqcTestnet({filePath:path.join(dir,'mainnet.json'),validators:[]}),/only be opened/);
 const testnetNode=new VoinNode('voin-testnet-1');
 // Registry entries must have distinct, valid public-key/address bindings; use four genuine identities.
 const real=[];
 for(let i=0;i<4;i++){const v=await makeIdentity(dir,'registry-'+i);real.push({address:v.identity.address,publicKey:v.created.publicKey});}
 const engine=await testnetNode.openPqcTestnet({filePath:path.join(dir,'testnet.json'),validators:real});
 assert.equal(engine.getBlocks().length,0);
});

test('persistent node rejects legacy bare vote arrays as a finality bypass',async t=>{
 const dir=await temp(t), validators=[];
 for(let i=0;i<4;i++){const x=await makeIdentity(dir,'legacy-guard-'+i);validators.push({address:x.identity.address,publicKey:x.created.publicKey});}
 const node=await VoinPqcPersistentTestnetNode.open({filePath:path.join(dir,'state.json'),validators});
 const proposal=node.createProposal();
 await assert.rejects(node.commitBlock(proposal,[]),/verified BFT precommit QC is required/);
 assert.equal(node.getBlocks().length,0);
});

