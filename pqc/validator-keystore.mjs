import { createHash, randomBytes, scryptSync, createCipheriv, createDecipheriv } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { generateSigningKeyPair, signMessage } from './voin-pqc.mjs';

const b64 = b => Buffer.from(b).toString('base64url');
const unb64 = (s, name) => {
  if (typeof s !== 'string' || !/^[A-Za-z0-9_-]+$/.test(s)) throw new TypeError('Invalid '+name);
  return Buffer.from(s, 'base64url');
};
const addressOf = pk => 'voinpqc1' + createHash('sha256').update(pk).digest('hex').slice(0,40);
const KDF = Object.freeze({ name:'scrypt', N:32768, r:8, p:1, keyLength:32 });

function derive(passphrase, salt) {
  if (typeof passphrase !== 'string' || Buffer.byteLength(passphrase) < 16) throw new Error('Keystore passphrase must be at least 16 bytes');
  return scryptSync(passphrase, salt, KDF.keyLength, { N:KDF.N, r:KDF.r, p:KDF.p, maxmem:64*1024*1024 });
}

/** Encrypted testnet keystore. Production deployments should use an HSM/KMS signer instead. */
export async function createValidatorKeystore({ filePath, passphrase }) {
  if (!filePath) throw new TypeError('filePath required');
  const kp = generateSigningKeyPair(), salt=randomBytes(16), iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',derive(passphrase,salt),iv);
  const ciphertext=Buffer.concat([cipher.update(kp.secretKey),cipher.final()]);
  const record={version:1,algorithm:'ML-DSA-65',kdf:KDF.name,kdfParams:{N:KDF.N,r:KDF.r,p:KDF.p},cipher:'aes-256-gcm',salt:b64(salt),iv:b64(iv),tag:b64(cipher.getAuthTag()),ciphertext:b64(ciphertext),publicKey:b64(kp.publicKey),address:addressOf(kp.publicKey)};
  const target=path.resolve(filePath); await fs.mkdir(path.dirname(target),{recursive:true});
  const temp=target+'.'+process.pid+'.'+b64(randomBytes(6))+'.tmp';
  const handle=await fs.open(temp,'wx',0o600);
  try { await handle.writeFile(JSON.stringify(record)); await handle.sync(); } finally { await handle.close(); }
  await fs.rename(temp,target);
  await fs.chmod(target,0o600);
  return {address:record.address,publicKey:record.publicKey,filePath:target};
}

/** Decrypts into process memory only; never returns or exports the secret key. */
export async function openValidatorKeystore({ filePath, passphrase }) {
  const record=JSON.parse(await fs.readFile(filePath,'utf8'));
  if(record.version!==1 || record.algorithm!=='ML-DSA-65' || record.cipher!=='aes-256-gcm' || record.kdf!=='scrypt') throw new Error('Unsupported validator keystore format');
  const decipher=createDecipheriv('aes-256-gcm',derive(passphrase,unb64(record.salt,'salt')),unb64(record.iv,'iv'));
  decipher.setAuthTag(unb64(record.tag,'authentication tag'));
  const secretKey=Buffer.concat([decipher.update(unb64(record.ciphertext,'ciphertext')),decipher.final()]);
  const publicKey=unb64(record.publicKey,'public key');
  if(addressOf(publicKey)!==record.address) throw new Error('Validator keystore identity mismatch');
  return Object.freeze({
    address:record.address, publicKey:record.publicKey,
    sign(message) { if(!(message instanceof Uint8Array) || message.length===0) throw new TypeError('message must be non-empty bytes'); return signMessage(message,secretKey); }
  });
}
