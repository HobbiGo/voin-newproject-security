'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const VoinWallet = require('../wallet');
const VoinNode = require('../voin-node');
const { createDatabase } = require('../database');

const TEST_CHAIN_ID = 'voin-testnet-alpha';
const VALID_RECIPIENT = 'voin1recipient_bob_1234567890123456789012345';

async function setupTestEnvironment(t, initialBalance = 100n, initialNonce = 0n) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voin-ledger-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const database = createDatabase({ filePath: path.join(dir, 'isolated.db') });
  await database.initDB();
  const node = new VoinNode(TEST_CHAIN_ID, database);
  const wallet = VoinWallet.generate();
  wallet.setupSecurity('password', 'test-only-credential-42');
  await node.setAccountState(wallet.publicKey, initialBalance, initialNonce);
  return { node, wallet, database };
}

function makeSigned(wallet, { recipient = VALID_RECIPIENT, amount = '30', fee = '2', nonce = '1' } = {}) {
  const tx = { chainId: TEST_CHAIN_ID, sender: wallet.publicKey, recipient, amount, fee, nonce };
  return wallet.signTransaction(tx, 'test-only-credential-42');
}

test('Skenario 1: transaksi normal memperbarui sender, recipient, dan nonce', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t);
  const signedTx = makeSigned(wallet);
  assert.equal(await node.verifyAndProcessTransaction(signedTx), true);
  const sender = await node.getAccountState(wallet.publicKey);
  const recipient = await node.getAccountState(VALID_RECIPIENT);
  assert.deepEqual(sender, { balance: 68n, nonce: 1n });
  assert.deepEqual(recipient, { balance: 30n, nonce: 0n });
  assert.equal(node.getCollectedFees(), 2n);
});

test('Skenario 2: kredensial salah tidak mengubah ledger', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t);
  const tx = { chainId: TEST_CHAIN_ID, sender: wallet.publicKey, recipient: VALID_RECIPIENT, amount: '10', fee: '1', nonce: '1' };
  assert.throws(() => wallet.signTransaction(tx, 'wrong-credential-000'), /Verifikasi gagal: PIN salah/);
  assert.deepEqual(await node.getAccountState(wallet.publicKey), { balance: 100n, nonce: 0n });
});

test('Skenario 3: saldo kurang menolak seluruh perubahan', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t, 10n);
  await assert.rejects(node.verifyAndProcessTransaction(makeSigned(wallet, { amount: '50' })), /Saldo tidak cukup/);
  assert.deepEqual(await node.getAccountState(wallet.publicKey), { balance: 10n, nonce: 0n });
  assert.equal(await node.getAccountState(VALID_RECIPIENT), undefined);
  assert.equal(node.getCollectedFees(), 0n);
});

test('Skenario 4: replay transaksi ditolak', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t);
  const signedTx = makeSigned(wallet, { amount: '10', fee: '1' });
  await node.verifyAndProcessTransaction(signedTx);
  await assert.rejects(node.verifyAndProcessTransaction(signedTx), /Nonce tidak valid/);
});

test('Skenario 5: chain ID berbeda ditolak', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t);
  const tx = { chainId: 'voin-malicious-chain', sender: wallet.publicKey, recipient: VALID_RECIPIENT, amount: '10', fee: '1', nonce: '1' };
  await assert.rejects(node.verifyAndProcessTransaction(wallet.signTransaction(tx, 'test-only-credential-42')), /Chain ID tidak cocok/);
});

test('Skenario 6: perubahan payload setelah signing ditolak', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t);
  const signedTx = makeSigned(wallet);
  assert.throws(() => { signedTx.txData.amount = '999'; }, TypeError);
  await assert.rejects(node.verifyAndProcessTransaction({ ...signedTx, txData: { ...signedTx.txData, amount: '999' } }), /Tanda tangan kriptografi tidak sah/);
});

test('Skenario 7: dua transaksi nonce sama bersamaan hanya satu yang commit', async (t) => {
  const { node, wallet } = await setupTestEnvironment(t, 100n);
  const first = makeSigned(wallet, { amount: '60', fee: '1', nonce: '1' });
  const second = makeSigned(wallet, { amount: '50', fee: '1', nonce: '1' });
  const results = await Promise.allSettled([
    node.verifyAndProcessTransaction(first),
    node.verifyAndProcessTransaction(second)
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  const sender = await node.getAccountState(wallet.publicKey);
  const recipient = await node.getAccountState(VALID_RECIPIENT);
  assert.equal(sender.nonce, 1n);
  assert.equal(sender.balance + recipient.balance + node.getCollectedFees(), 100n);
});

test('Skenario 8: transfer gagal tidak meninggalkan debit/kredit/nonce parsial', async (t) => {
  const { node, wallet, database } = await setupTestEnvironment(t, 100n);
  const original = database.applyTransfer;
  database.applyTransfer = async () => { throw new Error('simulated storage failure before transaction'); };
  await assert.rejects(node.verifyAndProcessTransaction(makeSigned(wallet)), /simulated storage failure/);
  database.applyTransfer = original;
  assert.deepEqual(await node.getAccountState(wallet.publicKey), { balance: 100n, nonce: 0n });
  assert.equal(await node.getAccountState(VALID_RECIPIENT), undefined);
  assert.equal(node.getCollectedFees(), 0n);
});

test('Skenario 9: commit bertahan setelah database dibuka ulang', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voin-ledger-reopen-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const filePath = path.join(dir, 'ledger.db');
  const firstDb = createDatabase({ filePath });
  await firstDb.initDB();
  const wallet = VoinWallet.generate();
  wallet.setupSecurity('password', 'test-only-credential-42');
  const node = new VoinNode(TEST_CHAIN_ID, firstDb);
  await node.setAccountState(wallet.publicKey, 100n, 0n);
  await node.verifyAndProcessTransaction(makeSigned(wallet));
  const reopened = createDatabase({ filePath });
  await reopened.initDB();
  assert.deepEqual(await reopened.getAccount(wallet.publicKey), { balance: 68n, nonce: 1n });
  assert.deepEqual(await reopened.getAccount(VALID_RECIPIENT), { balance: 30n, nonce: 0n });
});
