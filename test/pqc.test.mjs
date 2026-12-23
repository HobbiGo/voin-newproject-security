import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateKemKeyPair,
  encapsulateSharedSecret,
  decapsulateSharedSecret,
  generateSigningKeyPair,
  signMessage,
  verifyMessage,
  PQC_PROFILE,
} from '../pqc/voin-pqc.mjs';

test('VOIN PQC profile identifies the prototype algorithms', () => {
  assert.equal(PQC_PROFILE.kem, 'ML-KEM-768');
  assert.equal(PQC_PROFILE.signature, 'ML-DSA-65');
  assert.equal(PQC_PROFILE.status, 'prototype-not-production');
});

test('ML-KEM-768 encapsulation and decapsulation derive the same secret', () => {
  const recipient = generateKemKeyPair();
  const { cipherText, sharedSecret: senderSecret } =
    encapsulateSharedSecret(recipient.publicKey);
  const recipientSecret = decapsulateSharedSecret(cipherText, recipient.secretKey);

  assert.deepEqual(senderSecret, recipientSecret);
});

test('ML-KEM-768 ciphertext decapsulated by a different key does not match', () => {
  const recipient = generateKemKeyPair();
  const unrelated = generateKemKeyPair();
  const { cipherText, sharedSecret } = encapsulateSharedSecret(recipient.publicKey);
  const wrongSecret = decapsulateSharedSecret(cipherText, unrelated.secretKey);

  assert.notDeepEqual(wrongSecret, sharedSecret);
});

test('ML-DSA-65 verifies a valid signature and rejects a changed message', () => {
  const signer = generateSigningKeyPair();
  const message = new TextEncoder().encode('VOIN test transaction v1');
  const signature = signMessage(message, signer.secretKey);

  assert.equal(verifyMessage(signature, message, signer.publicKey), true);

  const changedMessage = new TextEncoder().encode('VOIN altered transaction v1');
  assert.equal(verifyMessage(signature, changedMessage, signer.publicKey), false);
});

test('PQC API rejects empty or incorrectly typed inputs', () => {
  assert.throws(() => encapsulateSharedSecret('not-bytes'), /Uint8Array/);
  assert.throws(() => signMessage(new Uint8Array(), new Uint8Array([1])), /Uint8Array/);
  assert.throws(() => verifyMessage(new Uint8Array([1]), new Uint8Array(), new Uint8Array([1])), /Uint8Array/);
});
