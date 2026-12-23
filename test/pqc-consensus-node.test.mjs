import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VoinPqcTestnetWallet } from '../pqc/wallet-pqc.mjs';
import { createPqcTestnetValidatorIdentity, signPqcTestnetBlock, VoinPqcPersistentTestnetNode } from '../pqc/consensus-node.mjs';

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voin-pqc-node-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const identities = Array.from({ length: 4 }, () => createPqcTestnetValidatorIdentity());
  const validators = identities.map(({ address, publicKey }) => ({ address, publicKey }));
  const filePath = path.join(dir, 'state.json');
  const node = await VoinPqcPersistentTestnetNode.open({ filePath, validators });
  return { filePath, identities, validators, node };
}

test('persistent node commits only after 2/3+1 ML-DSA validator quorum and reloads state', async t => {
  const { filePath, identities, validators, node } = await fixture(t);
  const sender = new VoinPqcTestnetWallet(), recipient = new VoinPqcTestnetWallet();
  await node.fundTestnetAccount(sender.address, 1000n);
  const tx = sender.signTransaction({ recipient: recipient.address, amount: '125', fee: '2', nonce: '1' });
  await node.submitTransaction(tx);
  const proposal = node.createProposal();
  const votes = identities.slice(0, 3).map(identity => signPqcTestnetBlock(proposal, identity));
  const committed = await node.commitBlock(proposal, votes);
  assert.equal(committed.committed, true);
  assert.equal(committed.quorum, 3);
  const reloaded = await VoinPqcPersistentTestnetNode.open({ filePath, validators });
  assert.equal(reloaded.getBalance(sender.address), 873n);
  assert.equal(reloaded.getBalance(recipient.address), 125n);
  assert.equal(reloaded.getNonce(sender.address), 1n);
  assert.equal(reloaded.getBlocks().length, 1);
  assert.equal(reloaded.getMempool().length, 0);
});

test('node rejects insufficient, duplicate, and invalid validator votes', async t => {
  const { node, identities } = await fixture(t);
  const proposal = node.createProposal();
  await assert.rejects(node.commitBlock(proposal, identities.slice(0, 2).map(i => signPqcTestnetBlock(proposal, i))), /quorum/);
  const badVotes = identities.slice(0, 3).map(i => signPqcTestnetBlock(proposal, i));
  badVotes[2] = badVotes[0];
  await assert.rejects(node.commitBlock(proposal, badVotes), /duplicate/);
  const invalid = identities.slice(0, 3).map(i => signPqcTestnetBlock(proposal, i));
  invalid[0] = { ...invalid[0], signature: 'AAAA' };
  await assert.rejects(node.commitBlock(proposal, invalid), /Invalid validator vote/);
});

test('node rejects state profile mismatch on restart', async t => {
  const { filePath, validators } = await fixture(t);
  await assert.rejects(VoinPqcPersistentTestnetNode.open({ filePath, chainId: 'different-chain', validators }), /profile mismatch/);
});
