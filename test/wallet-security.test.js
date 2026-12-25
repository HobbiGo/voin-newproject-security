'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ec } = require('../crypto-utils');
const Wallet = require('../wallet');

const TX = Object.freeze({
  chainId: 'voin-testnet-alpha',
  sender: 'placeholder',
  recipient: 'voin1recipient000000000000000000000000000000000000',
  amount: '12',
  fee: '1',
  nonce: '1'
});

function makeWallet() {
  const wallet = Wallet.generate();
  wallet.setupSecurity('password', 'test-only-credential-42');
  return wallet;
}

test('wallet does not expose its private signing key as a public property', () => {
  const wallet = makeWallet();
  assert.equal(wallet.signingKey, undefined);
  assert.equal(Object.hasOwn(wallet, 'privateKey'), false);
  assert.equal(Object.keys(wallet).includes('signingKey'), false);
});

test('wallet rejects invalid private scalars', () => {
  assert.throws(
    () => new Wallet('0'.repeat(64)),
    /Private key bukan scalar secp256k1 yang valid/
  );
});

test('wallet requires an explicit supported credential type and strong length', () => {
  const wallet = Wallet.generate();
  assert.throws(() => wallet.setupSecurity('biometric', 'test-only-credential-42'), /Tipe kredensial/);
  assert.throws(() => wallet.setupSecurity('pin', '123456'), /8–128 karakter/);
  assert.throws(() => wallet.signTransaction(TX, 'test-only-credential-42'), /PIN belum disetup/);
});

test('wallet signs transaction data and signature verifies against its public key', () => {
  const wallet = makeWallet();
  const txData = { ...TX, sender: wallet.publicKey };
  const signed = wallet.signTransaction(txData, 'test-only-credential-42');
  const key = ec.keyFromPublic(signed.publicKey, 'hex');
  const { canonicalizeAndHash } = require('../crypto-utils');
  const { txHash } = canonicalizeAndHash(signed.txData);

  assert.equal(key.verify(txHash, signed.signature), true);
  assert.equal(signed.publicKey, wallet.publicKey);
});

test('wallet rejects incorrect credential without producing a signature', () => {
  const wallet = makeWallet();
  const txData = { ...TX, sender: wallet.publicKey };
  assert.throws(
    () => wallet.signTransaction(txData, 'wrong-credential-000'),
    /Verifikasi gagal: PIN salah/
  );
});

test('signed transaction payload is immutable at the top level', () => {
  const wallet = makeWallet();
  const signed = wallet.signTransaction(
    { ...TX, sender: wallet.publicKey },
    'test-only-credential-42'
  );
  assert.equal(Object.isFrozen(signed.txData), true);
  assert.throws(() => { signed.txData.amount = '999'; }, TypeError);
});
