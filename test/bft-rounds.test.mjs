import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { generateSigningKeyPair, signMessage } from '../pqc/voin-pqc.mjs';
import {
  createBftVote, assembleBftQC, verifyBftQC, createViewChange,
  verifyViewChangeCertificate, assertSafeBftProposal
} from '../pqc/bft-rounds.mjs';

const enc = new TextEncoder();
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const bytes = value => enc.encode(JSON.stringify(canonical(value)));
const b64 = value => Buffer.from(value).toString('base64url');
function makeCommittee() {
  const identities = Array.from({ length: 4 }, () => {
    const kp = generateSigningKeyPair();
    return {
      address: 'voinpqc1' + createHash('sha256').update(kp.publicKey).digest('hex').slice(0, 40),
      publicKey: b64(kp.publicKey),
      sign: message => signMessage(message, kp.secretKey)
    };
  });
  return { identities, committee: identities.map(({ address, publicKey }) => ({ address, publicKey })) };
}
function makeQC(identities, committee, { round = 0, phase = 'precommit', blockHash = 'a'.repeat(64) } = {}) {
  const votes = identities.slice(0, 3).map(identity => createBftVote({
    chainId: 'voin-testnet-1', height: 9, round, phase, blockHash, identity
  }));
  return assembleBftQC({ votes, committee });
}

test('verifies a 3-of-4 precommit quorum certificate and rejects insufficient votes', () => {
  const { identities, committee } = makeCommittee();
  const qc = makeQC(identities, committee);
  assert.equal(verifyBftQC({ qc, committee }).quorum, 3);
  const short = { ...qc, votes: qc.votes.slice(0, 2) };
  assert.throws(() => verifyBftQC({ qc: short, committee }), /quorum not reached/);
});

test('rejects duplicate validators and signatures over a different block', () => {
  const { identities, committee } = makeCommittee();
  const qc = makeQC(identities, committee);
  assert.throws(() => verifyBftQC({ qc: { ...qc, votes: [qc.votes[0], qc.votes[0], qc.votes[2]] }, committee }), /duplicate vote/);
  assert.throws(() => verifyBftQC({ qc: { ...qc, blockHash: 'b'.repeat(64) }, committee }), /invalid or duplicate vote/);
});

test('view-change quorum carries forward the highest precommit lock', () => {
  const { identities, committee } = makeCommittee();
  const lock = makeQC(identities, committee, { round: 1, blockHash: 'c'.repeat(64) });
  const messages = identities.slice(0, 3).map(identity => createViewChange({
    chainId: 'voin-testnet-1', height: 9, targetRound: 2, lockedQC: lock, committee, identity
  }));
  const certificate = { type: 'VOIN-BFT-VIEW-CHANGE-CERT-v1', chainId: 'voin-testnet-1', height: 9, targetRound: 2, messages };
  const result = verifyViewChangeCertificate({ certificate, committee });
  assert.equal(result.highestLock.blockHash, 'c'.repeat(64));
  assert.equal(assertSafeBftProposal({
    proposal: { chainId: 'voin-testnet-1', height: 9, round: 2, blockHash: 'c'.repeat(64) },
    viewChangeCertificate: certificate, committee
  }).safe, true);
  assert.throws(() => assertSafeBftProposal({
    proposal: { chainId: 'voin-testnet-1', height: 9, round: 2, blockHash: 'd'.repeat(64) },
    viewChangeCertificate: certificate, committee
  }), /highest certified lock/);
});

test('view-change rejects forged messages and conflicting same-round locks', () => {
  const { identities, committee } = makeCommittee();
  const lockA = makeQC(identities, committee, { round: 1, blockHash: 'e'.repeat(64) });
  const lockB = makeQC(identities, committee, { round: 1, blockHash: 'f'.repeat(64) });
  const messages = [
    createViewChange({ chainId: 'voin-testnet-1', height: 9, targetRound: 2, lockedQC: lockA, committee, identity: identities[0] }),
    createViewChange({ chainId: 'voin-testnet-1', height: 9, targetRound: 2, lockedQC: lockB, committee, identity: identities[1] }),
    createViewChange({ chainId: 'voin-testnet-1', height: 9, targetRound: 2, committee, identity: identities[2] })
  ];
  const certificate = { type: 'VOIN-BFT-VIEW-CHANGE-CERT-v1', chainId: 'voin-testnet-1', height: 9, targetRound: 2, messages };
  assert.throws(() => verifyViewChangeCertificate({ certificate, committee }), /Conflicting locks/);
  const forged = { ...certificate, messages: messages.map((m, i) => i ? m : { ...m, targetRound: 1 }) };
  assert.throws(() => verifyViewChangeCertificate({ certificate: forged, committee }), /Invalid or duplicate view-change/);
});
