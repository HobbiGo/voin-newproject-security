'use strict';

const crypto = require('crypto');
const { canonicalizeAndHash, ec } = require('./crypto-utils');

const CREDENTIAL_BYTES = 32;
const SCRYPT_OPTIONS = Object.freeze({ N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

class Wallet {
  #signingKey;
  #credentialSalt;
  #credentialHash;
  #credentialType;

  constructor(privateKeyHex) {
    if (typeof privateKeyHex !== 'string' || !/^[0-9a-fA-F]{64}$/.test(privateKeyHex)) {
      throw new Error('[Wallet] Private key harus 64 karakter hex.');
    }

    let signingKey;
    try {
      signingKey = ec.keyFromPrivate(privateKeyHex, 'hex');
      if (!signingKey.validate().result) throw new Error('invalid scalar');
    } catch {
      throw new Error('[Wallet] Private key bukan scalar secp256k1 yang valid.');
    }

    this.#signingKey = signingKey;
    this.publicKey = signingKey.getPublic('hex');
    this.#credentialSalt = null;
    this.#credentialHash = null;
    this.#credentialType = null;
  }

  static generate() {
    const keyPair = ec.genKeyPair();
    return new Wallet(keyPair.getPrivate('hex').padStart(64, '0'));
  }

  setupSecurity(type, credential) {
    if (type !== 'pin' && type !== 'password') {
      throw new Error('[Wallet Security] Tipe kredensial harus pin atau password.');
    }
    if (typeof credential !== 'string' || credential.length < 8 || credential.length > 128) {
      throw new Error('[Wallet Security] Kredensial harus 8–128 karakter.');
    }

    const salt = crypto.randomBytes(16);
    const derived = crypto.scryptSync(credential, salt, CREDENTIAL_BYTES, SCRYPT_OPTIONS);
    this.#credentialSalt = salt;
    this.#credentialHash = derived;
    this.#credentialType = type;
  }

  #verifyCredential(credential) {
    if (!this.#credentialHash || !this.#credentialSalt) {
      throw new Error('[Wallet Security] PIN belum disetup.');
    }
    if (typeof credential !== 'string') {
      throw new Error('[Wallet Security] Kredensial wajib diisi.');
    }

    const candidate = crypto.scryptSync(
      credential,
      this.#credentialSalt,
      CREDENTIAL_BYTES,
      SCRYPT_OPTIONS
    );
    if (!crypto.timingSafeEqual(candidate, this.#credentialHash)) {
      throw new Error('[Wallet Security] Verifikasi gagal: PIN salah!');
    }
  }

  signTransaction(txData, credential) {
    this.#verifyCredential(credential);
    const { txHash } = canonicalizeAndHash(txData);
    const signature = this.#signingKey.sign(txHash, { canonical: true });

    return {
      txData: Object.freeze({ ...txData }),
      publicKey: this.publicKey,
      signature: {
        r: signature.r.toString(16).padStart(64, '0'),
        s: signature.s.toString(16).padStart(64, '0'),
      },
    };
  }
}

module.exports = Wallet;
