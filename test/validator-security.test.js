'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ec } = require('../crypto-utils');
const Wallet = require('../wallet');
const { validateTransactionStructure, validateSignatureFormat } = require('../validator');

const RECIPIENT = 'voin1' + 'a'.repeat(38);

function signedFixture() {
  const wallet = Wallet.generate();
  wallet.setupSecurity('password', 'validator-test-credential-42');
  const txData = {
    chainId: 'voin-testnet-alpha',
    sender: wallet.publicKey,
    recipient: RECIPIENT,
    amount: '15',
    fee: '1',
    nonce: '1'
  };
  const signed = wallet.signTransaction(txData, 'validator-test-credential-42');
  return { wallet, txData, signed };
}

test('validator accepts a well-formed signed secp256k1 transaction', () => {
  const { signed } = signedFixture();
  assert.equal(validateTransactionStructure(signed.txData), true);
  assert.equal(validateSignatureFormat(signed.signature, signed.publicKey), true);
});

test('validator rejects unknown transaction fields', () => {
  const { txData } = signedFixture();
  assert.throws(
    () => validateTransactionStructure({ ...txData, memo: 'unexpected' }),
    /Field tidak dikenal/
  );
});

test('validator rejects numeric JSON values where decimal strings are required', () => {
  const { txData } = signedFixture();
  assert.throws(
    () => validateTransactionStructure({ ...txData, amount: 15 }),
    /harus string desimal/
  );
});

test('validator rejects zero and out-of-range ECDSA signature scalars', () => {
  const { signed } = signedFixture();
  const order = ec.curve.n;
  assert.throws(
    () => validateSignatureFormat({ r: '0'.repeat(64), s: signed.signature.s }, signed.publicKey),
    /berada dalam rentang/
  );
  assert.throws(
    () => validateSignatureFormat({ r: order.toString(16).padStart(64, '0'), s: signed.signature.s }, signed.publicKey),
    /berada dalam rentang/
  );
});

test('validator rejects mathematically equivalent high-S signature encodings', () => {
  const { signed } = signedFixture();
  const highS = ec.curve.n.sub(new (ec.curve.n.constructor)(signed.signature.s, 16));
  const highSignature = {
    r: signed.signature.r,
    s: highS.toString(16).padStart(64, '0')
  };
  assert.throws(
    () => validateSignatureFormat(highSignature, signed.publicKey),
    /high-S/
  );
});

test('validator rejects malformed public keys', () => {
  const { signed } = signedFixture();
  assert.throws(
    () => validateSignatureFormat(signed.signature, 'ab'.repeat(33)),
    /gagal divalidasi kurva/
  );
});
