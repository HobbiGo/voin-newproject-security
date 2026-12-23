import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { generateSigningKeyPair, signMessage } from '../pqc/voin-pqc.mjs';
import { VoinPqcPersistentTestnetNode, signPqcTestnetBftVote } from '../pqc/consensus-node.mjs';
import { assembleBftQC, createViewChange } from '../pqc/bft-rounds.mjs';

const enc = new TextEncoder();
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const bytes = value => enc.encode(JSON.stringify(canonical(value)));
const hash = value => createHash('sha256').update(bytes(value)).digest('hex');
const b64 = value => Buffer.from(value).toString('base64url');

function makeValidators() {
  const identities = Array.from({ length: 4 }, () => {
    const kp = generateSigningKeyPair();
    return {
      address: 'voinpqc1' + createHash('sha256').update(kp.publicKey).digest('hex').slice(0, 40),
      publicKey: b64(kp.publicKey),
      secretKey: b64(kp.secretKey),
      sign: message => signMessage(message, kp.secretKey)
    };
  });
  return {
    identities,
    validators: identities.map(({ address, publicKey }) => ({ address, publicKey }))
  };
}

async function makeNode(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'voin-bft-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { identities, validators } = makeValidators();
  const node = await VoinPqcPersistentTestnetNode.open({
    filePath: path.join(dir, 'state.json'), validators
  });
  return { node, identities, validators };
}

function makeCertificate(proposal, identities, validators, round = 0) {
  const blockHash = hash(proposal);
  const votes = identities.slice(0, 3).map(identity => signPqcTestnetBftVote({
    proposal, round, phase: 'precommit', identity
  }));
  return assembleBftQC({ votes, committee: validators });
}

test('persistent node commits an empty block only with a matching 3-of-4 BFT precommit QC', async t => {
  const { node, identities, validators } = await makeNode(t);
  const proposal = node.createProposal();
  const qc = makeCertificate(proposal, identities, validators);
  const result = await node.commitBlock(proposal, qc);
  assert.equal(result.committed, true);
  assert.equal(result.finalized, true);
  assert.equal(result.certificateType, 'VOIN-BFT-QC-v1');
  assert.equal(node.getBlocks().length, 1);
});

test('persistent node rejects a QC for a different proposal and rejects bare vote arrays', async t => {
  const { node, identities, validators } = await makeNode(t);
  const proposal = node.createProposal();
  const qc = makeCertificate(proposal, identities, validators);
  const wrong = { ...qc, blockHash: 'f'.repeat(64) };
  await assert.rejects(node.commitBlock(proposal, wrong), /invalid or duplicate vote|invalid signature/);
  await assert.rejects(node.commitBlock(proposal, qc.votes), /Invalid block proposal or finality certificate/);
  assert.equal(node.getBlocks().length, 0);
});

test('persistent node refuses a QC with fewer than three distinct validators', async t => {
  const { node, identities, validators } = await makeNode(t);
  const proposal = node.createProposal();
  const qc = makeCertificate(proposal, identities, validators);
  const short = { ...qc, votes: qc.votes.slice(0, 2) };
  await assert.rejects(node.commitBlock(proposal, short), /quorum not reached/);
  assert.equal(node.getBlocks().length, 0);
});

test('rounds above zero require a certified view-change and preserve its lock', async t => {
  const { node, identities, validators } = await makeNode(t);
  const proposal = node.createProposal();
  const blockHash = hash(proposal);
  const lockVotes = identities.slice(0, 3).map(identity => signPqcTestnetBftVote({
    proposal, round: 1, phase: 'precommit', identity
  }));
  const lockQC = assembleBftQC({ votes: lockVotes, committee: validators });
  const messages = identities.slice(0, 3).map(identity => createViewChange({
    chainId: proposal.chainId, height: proposal.height, targetRound: 2,
    lockedQC: lockQC, committee: validators, identity
  }));
  const viewChangeCertificate = {
    type: 'VOIN-BFT-VIEW-CHANGE-CERT-v1', chainId: proposal.chainId,
    height: proposal.height, targetRound: 2, messages
  };
  const qcAtRoundTwo = makeCertificate(proposal, identities, validators, 2);
  await assert.rejects(node.commitBlock(proposal, qcAtRoundTwo), /view-change is required/);
  const withViewChange = { ...qcAtRoundTwo, viewChangeCertificate };
  const result = await node.commitBlock(proposal, withViewChange);
  assert.equal(result.round, 2);
  assert.equal(result.finalized, true);
});

test('legacy finality certificate cannot bypass the BFT QC commit gate', async t => {
  const { node } = await makeNode(t);
  const proposal = node.createProposal();
  await assert.rejects(node.commitBlock(proposal, {
    type: 'VOIN-PQC-FINALITY-CERT-v1', round: 0, votes: []
  }), /Only a verified VOIN BFT precommit QC/);
  assert.equal(node.getBlocks().length, 0);
});
