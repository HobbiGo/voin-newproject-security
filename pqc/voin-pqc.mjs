import { ml_kem768 } from '@noble/post-quantum/ml-kem.js';
import { ml_dsa65 } from '@noble/post-quantum/ml-dsa.js';

const encoder = new TextEncoder();
const SIGNATURE_CONTEXT = encoder.encode('VOIN-PQC-MLDSA65-v1');

function requireBytes(value, name) {
  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new TypeError(`${name} must be a non-empty Uint8Array`);
  }
}

/**
 * Prototype ML-KEM-768 key generation (NIST FIPS 203).
 * Keep secretKey in a dedicated secret manager/HSM in production.
 */
export function generateKemKeyPair() {
  return ml_kem768.keygen();
}

/**
 * Encapsulate a shared secret for the holder of recipientPublicKey.
 * This does not authenticate the peer; authenticate public keys separately.
 */
export function encapsulateSharedSecret(recipientPublicKey) {
  requireBytes(recipientPublicKey, 'recipientPublicKey');
  return ml_kem768.encapsulate(recipientPublicKey);
}

/** Decapsulate an ML-KEM-768 ciphertext with the recipient secret key. */
export function decapsulateSharedSecret(cipherText, recipientSecretKey) {
  requireBytes(cipherText, 'cipherText');
  requireBytes(recipientSecretKey, 'recipientSecretKey');
  return ml_kem768.decapsulate(cipherText, recipientSecretKey);
}

/** Prototype ML-DSA-65 key generation (NIST FIPS 204). */
export function generateSigningKeyPair() {
  return ml_dsa65.keygen();
}

/** Sign bytes with VOIN domain separation. Protect secretKey as a private key. */
export function signMessage(message, secretKey) {
  requireBytes(message, 'message');
  requireBytes(secretKey, 'secretKey');
  return ml_dsa65.sign(message, secretKey, { context: SIGNATURE_CONTEXT });
}

/** Verify a VOIN ML-DSA-65 signature. Invalid signatures return false. */
export function verifyMessage(signature, message, publicKey) {
  requireBytes(signature, 'signature');
  requireBytes(message, 'message');
  requireBytes(publicKey, 'publicKey');
  return ml_dsa65.verify(signature, message, publicKey, { context: SIGNATURE_CONTEXT });
}

export const PQC_PROFILE = Object.freeze({
  kem: 'ML-KEM-768',
  kemStandard: 'NIST FIPS 203',
  signature: 'ML-DSA-65',
  signatureStandard: 'NIST FIPS 204',
  status: 'prototype-not-production',
});
