import http from 'node:http';
import https from 'node:https';
import { randomBytes, createHash } from 'node:crypto';
import { verifyMessage } from './voin-pqc.mjs';
const enc=new TextEncoder(), canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(k=>[k,canonical(v[k])])):v;
const bytes=v=>enc.encode(JSON.stringify(canonical(v))), b64=v=>Buffer.from(v).toString('base64url');
const decode=s=>{if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s))throw new TypeError('Invalid base64url');return new Uint8Array(Buffer.from(s,'base64url'));};
const bodyHash=body=>createHash('sha256').update(bytes(body)).digest('hex');
function authPayload({sender,method,path,timestamp,nonce,bodyDigest}){return {domain:'VOIN-P2P-AUTH-v1',sender,method,path,timestamp,nonce,bodyDigest};}
function safeJson(req,limit=1024*1024){return new Promise((resolve,reject)=>{let data='';req.on('data',chunk=>{data+=chunk;if(Buffer.byteLength(data)>limit){reject(new Error('Request too large'));req.destroy();}});req.on('end',()=>{try{resolve(JSON.parse(data||'{}'));}catch{reject(new Error('Invalid JSON'));}});req.on('error',reject);});}

/** Authenticated JSON peer RPC. Non-loopback peers must use HTTPS; deploy behind mTLS as well. */
export function createPqcPeerServer({identity,peers,handlers={},maxClockSkewMs=30000}) {
  const registry=new Map(peers.map(p=>[p.address,decode(p.publicKey)])), replay=new Map();
  const server=http.createServer(async(req,res)=>{
    const send=(status,obj)=>{res.writeHead(status,{'content-type':'application/json','cache-control':'no-store'});res.end(JSON.stringify(obj));};
    if(req.method==='GET'&&req.url==='/health'){send(200,{ok:true,network:'testnet',address:identity.address});return;}
    if(req.method!=='POST'||!req.url.startsWith('/rpc/v1/')){send(404,{error:'not found'});return;}
    try{
      const body=await safeJson(req), a=body.auth, payload=body.payload;
      if(!a||!payload||typeof payload!=='object')throw new Error('Missing authenticated envelope');
      const pk=registry.get(a.sender);if(!pk)throw new Error('Unregistered peer');
      if(a.method!==req.method||a.path!==req.url||!Number.isSafeInteger(a.timestamp)||Math.abs(Date.now()-a.timestamp)>maxClockSkewMs)throw new Error('Invalid or expired peer timestamp');
      if(typeof a.nonce!=='string'||!/^[a-f0-9]{32}$/.test(a.nonce))throw new Error('Invalid peer nonce');
      const replayKey=a.sender+':'+a.nonce;if(replay.has(replayKey))throw new Error('Replayed peer request');
      const signed=authPayload({...a,bodyDigest:bodyHash(payload)});
      if(!verifyMessage(decode(a.signature),bytes(signed),pk))throw new Error('Invalid peer signature');
      replay.set(replayKey,Date.now());for(const [k,t] of replay)if(Date.now()-t>maxClockSkewMs*2)replay.delete(k);
      const action=req.url.slice('/rpc/v1/'.length), handler=handlers[action];if(typeof handler!=='function'){send(404,{error:'unknown RPC'});return;}
      const result=await handler({sender:a.sender,payload});send(200,{ok:true,result});
    }catch(e){send(401,{error:e.message||'unauthorized'});}
  });
  return server;
}
export async function sendPqcPeerRequest({url,identity,action,payload,timeoutMs=5000}) {
  const target=new URL('/rpc/v1/'+action,url);
  if(target.protocol!=='https:'&&!['localhost','127.0.0.1','::1'].includes(target.hostname))throw new Error('HTTPS is required for non-loopback peers');
  const method='POST',timestamp=Date.now(),nonce=randomBytes(16).toString('hex'),bodyDigest=bodyHash(payload);
  const signed=authPayload({sender:identity.address,method,path:target.pathname,timestamp,nonce,bodyDigest});
  const envelope={auth:{sender:identity.address,method,path:target.pathname,timestamp,nonce,signature:b64(identity.sign(bytes(signed)))},payload};
  const transport=target.protocol==='https:'?https:http;
  return new Promise((resolve,reject)=>{
    const data=JSON.stringify(envelope),req=transport.request(target,{method,headers:{'content-type':'application/json','content-length':Buffer.byteLength(data)},timeout:timeoutMs},res=>{
      let raw='';res.setEncoding('utf8');res.on('data',c=>raw+=c);res.on('end',()=>{let parsed;try{parsed=JSON.parse(raw);}catch{return reject(new Error('Invalid peer response'));}if(res.statusCode<200||res.statusCode>=300)return reject(new Error(parsed.error||'Peer RPC failed'));resolve(parsed.result);});
    });
    req.on('timeout',()=>req.destroy(new Error('Peer RPC timeout')));req.on('error',reject);req.end(data);
  });
}
