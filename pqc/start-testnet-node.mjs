import { promises as fs } from 'node:fs';
import { createPqcPeerServer } from './peer-network.mjs';
import { openValidatorKeystore } from './validator-keystore.mjs';
import VoinNode from '../voin-node.js';

const configPath=process.env.VOIN_PQC_NODE_CONFIG;
if(!configPath) throw new Error('Set VOIN_PQC_NODE_CONFIG to a node config JSON path');
const config=JSON.parse(await fs.readFile(configPath,'utf8'));
if(config.chainId!=='voin-testnet-1') throw new Error('This runner is testnet-only');
if((!config.statePath&&!config.databaseUrlEnv)||!config.keystorePath||!config.passphraseEnv||!Array.isArray(config.validators)||!Array.isArray(config.peers)) throw new Error('Incomplete node configuration');
const passphrase=process.env[config.passphraseEnv];
if(!passphrase) throw new Error('Validator keystore passphrase environment variable is missing');
const identity=await openValidatorKeystore({filePath:config.keystorePath,passphrase});
const registered=config.validators.find(v=>v.address===identity.address&&v.publicKey===identity.publicKey);
if(!registered) throw new Error('Local validator identity is not in the configured validator set');
const nodeEntry=new VoinNode(config.chainId);
let ledger=null;
if(config.databaseUrlEnv){
 const connectionString=process.env[config.databaseUrlEnv];
 if(!connectionString) throw new Error('Testnet database connection secret is missing');
 const { VoinPostgresTestnetLedger }=await import('./postgres-ledger.mjs');
 ledger=await VoinPostgresTestnetLedger.connect({connectionString,chainId:config.chainId});
}
const engine=await nodeEntry.openPqcTestnet({filePath:config.statePath,validators:config.validators,repository:ledger});
const server=createPqcPeerServer({
 identity, peers:config.peers,
 handlers:{
  'status':async()=>({chainId:config.chainId,height:engine.getBlocks().length,mempool:engine.getMempool().length,validator:identity.address}),
  'submit-transaction':async({payload})=>engine.submitTransaction(payload.envelope),
  'create-proposal':async()=>engine.createProposal(),
  'commit-finality':async({payload})=>engine.commitBlock(payload.proposal,payload.certificate)
 }
});
const host=config.host??'127.0.0.1',port=config.port??0;
server.listen(port,host,()=>process.stdout.write(JSON.stringify({event:'pqc-testnet-node-ready',host,port:server.address().port,chainId:config.chainId,validator:identity.address})+'\n'));
const shutdown=()=>server.close(async()=>{if(ledger) await ledger.close();process.exit(0);});
process.on('SIGINT',shutdown);process.on('SIGTERM',shutdown);
