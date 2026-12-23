import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { VoinPqcTestnetWallet } from '../pqc/wallet-pqc.mjs';
import { createPqcTestnetValidatorIdentity, VoinPqcPersistentTestnetNode, signPqcTestnetBftVote } from '../pqc/consensus-node.mjs';
import { signFinalityVote, ValidatorVoteJournal } from '../pqc/finality.mjs';
import { signMessage } from '../pqc/voin-pqc.mjs';
import { assembleBftQC } from '../pqc/bft-rounds.mjs';

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voin-pqc-node-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const identities = Array.from({ length: 4 }, () => {
    const raw = createPqcTestnetValidatorIdentity();
    return {
      address: raw.address,
      publicKey: raw.publicKey,
      secretKey: raw.secretKey,
      sign: message => signMessage(message, new Uint8Array(Buffer.from(raw.secretKey, 'base64url')))
    };
  });
  const validators = identities.map(({ address, publicKey }) => ({ address, publicKey }));
  const journals = await Promise.all(identities.map((_, i) => ValidatorVoteJournal.open(path.join(dir, 'journal-' + i + '.json'))));
  const filePath = path.join(dir, 'state.json');
  const node = await VoinPqcPersistentTestnetNode.open({ filePath, validators });
  return { dir, filePath, identities, journals, validators, node };
}

test('persistent node commits only with a verified round-bound PQC finality certificate and reloads state', async t => {
  const { dir, filePath, identities, journals, validators, node } = await fixture(t);
  const sender = new VoinPqcTestnetWallet(), recipient = new VoinPqcTestnetWallet();
  await node.fundTestnetAccount(sender.address, 1000n);
  const tx = sender.signTransaction({ recipient: recipient.address, amount: '125', fee: '2', nonce: '1' });
  await node.submitTransaction(tx);
  const proposal = node.createProposal();
  const votes = identities.slice(0, 3).map(identity =>
    signPqcTestnetBftVote({ proposal, round: 0, phase: 'precommit', identity })
  );
  const certificate = assembleBftQC({ votes, committee: validators });
  const committed = await node.commitBlock(proposal, certificate);
  assert.equal(committed.finalized, true);
  assert.equal(committed.quorum, 3);
  const reloaded = await VoinPqcPersistentTestnetNode.open({ filePath, validators });
  assert.equal(reloaded.getBalance(sender.address), 873n);
  assert.equal(reloaded.getBalance(recipient.address), 125n);
  assert.equal(reloaded.getNonce(sender.address), 1n);
  assert.equal(reloaded.getBlocks().length, 1);
  assert.equal(reloaded.getMempool().length, 0);
});

test('node rejects legacy vote arrays and rejects insufficient, duplicate, and invalid finality votes', async t => {
  const { node, identities, journals } = await fixture(t);
  const proposal = node.createProposal();
  await assert.rejects(node.commitBlock(proposal, []), /verified BFT precommit QC is required/);
  const votes2 = await Promise.all(identities.slice(0, 2).map((identity, i) =>
    signFinalityVote({ proposal, round: 0, identity, journal: journals[i] })
  ));
  await assert.rejects(node.commitBlock(proposal, { type: 'VOIN-PQC-FINALITY-CERT-v1', round: 0, votes: votes2 }), /quorum/);
  const duplicateVotes = [votes2[0], votes2[0], ...await Promise.all(identities.slice(2, 3).map((identity, i) =>
    signFinalityVote({ proposal, round: 0, identity, journal: journals[i + 2] })
  ))];
  await assert.rejects(node.commitBlock(proposal, { type: 'VOIN-PQC-FINALITY-CERT-v1', round: 0, votes: duplicateVotes }), /duplicate/i);
  const validVotes = await Promise.all(identities.slice(0, 3).map((identity, i) =>
    signFinalityVote({ proposal, round: 1, identity, journal: journals[i] })
  ));
  validVotes[0] = { ...validVotes[0], signature: 'AAAA' };
  await assert.rejects(node.commitBlock(proposal, { type: 'VOIN-PQC-FINALITY-CERT-v1', round: 1, votes: validVotes }), /signature/i);
});

test('node rejects state profile mismatch on restart', async t => {
  const { filePath, validators } = await fixture(t);
  await assert.rejects(VoinPqcPersistentTestnetNode.open({ filePath, chainId: 'different-chain', validators }), /profile mismatch/);
});
