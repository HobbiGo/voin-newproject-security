import { createHash } from 'node:crypto';
import { verifyMessage } from './voin-pqc.mjs';

const enc = new TextEncoder();
const canonical = value => Array.isArray(value) ? value.map(canonical) : value && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])])) : value;
const bytes = value => enc.encode(JSON.stringify(canonical(value)));
const hash = value => createHash('sha256').update(bytes(value)).digest('hex');
const decode = (value, field) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value)) throw new TypeError('Invalid ' + field);
  return new Uint8Array(Buffer.from(value, 'base64url'));
};
const encode = value => Buffer.from(value).toString('base64url');
const quorumFor = count => Math.floor((2 * count) / 3) + 1;
const addressOf = publicKey => 'voinpqc1' + createHash('sha256').update(publicKey).digest('hex').slice(0, 40);

function validateCommittee(committee) {
  if (!Array.isArray(committee) || committee.length < 4) throw new RangeError('BFT testnet requires at least four validators');
  const map = new Map();
  for (const member of committee) {
    if (!member || typeof member.address !== 'string' || map.has(member.address)) throw new Error('Invalid or duplicate committee member');
    const publicKey = decode(member.publicKey, 'committee public key');
    if (addressOf(publicKey) !== member.address) throw new Error('Committee address/public-key mismatch');
    map.set(member.address, publicKey);
  }
  return map;
}
function votePayload({ chainId, height, round, phase, blockHash, validatorAddress }) {
  if (typeof chainId !== 'string' || !Number.isSafeInteger(height) || height < 1 ||
      !Number.isSafeInteger(round) || round < 0 || !['prevote', 'precommit'].includes(phase) ||
      !/^[a-f0-9]{64}$/.test(blockHash) || typeof validatorAddress !== 'string') throw new TypeError('Invalid BFT vote fields');
  return { domain: 'VOIN-BFT-VOTE-v1', chainId, height, round, phase, blockHash, validatorAddress };
}
function viewChangePayload({ chainId, height, targetRound, validatorAddress, lockedQC }) {
  if (typeof chainId !== 'string' || !Number.isSafeInteger(height) || height < 1 ||
      !Number.isSafeInteger(targetRound) || targetRound < 1 || typeof validatorAddress !== 'string')
    throw new TypeError('Invalid view-change fields');
  return {
    domain: 'VOIN-BFT-VIEW-CHANGE-v1', chainId, height, targetRound, validatorAddress,
    lockedQCHash: lockedQC ? hash(lockedQC) : null
  };
}

/** Create a signed prevote or precommit. identity.sign must use the validator's protected ML-DSA signer. */
export function createBftVote({ chainId, height, round, phase, blockHash, identity }) {
  const payload = votePayload({ chainId, height, round, phase, blockHash, validatorAddress: identity.address });
  return { ...payload, signature: encode(identity.sign(bytes(payload))) };
}

/** Verify a quorum certificate for one exact height, round, phase and block. */
export function verifyBftQC({ qc, committee }) {
  const registry = validateCommittee(committee);
  if (!qc || qc.type !== 'VOIN-BFT-QC-v1' || !Array.isArray(qc.votes)) throw new TypeError('Invalid BFT quorum certificate');
  const seen = new Set();
  for (const vote of qc.votes) {
    const pk = registry.get(vote.validatorAddress);
    if (!pk || seen.has(vote.validatorAddress) || vote.chainId !== qc.chainId ||
        vote.height !== qc.height || vote.round !== qc.round || vote.phase !== qc.phase ||
        vote.blockHash !== qc.blockHash) throw new Error('QC contains an invalid or duplicate vote');
    let valid = false;
    try {
      valid = verifyMessage(decode(vote.signature, 'BFT vote signature'),
        bytes(votePayload(vote)), pk);
    } catch { valid = false; }
    if (!valid) throw new Error('QC contains an invalid signature');
    seen.add(vote.validatorAddress);
  }
  const quorum = quorumFor(registry.size);
  if (seen.size < quorum) throw new Error('BFT quorum not reached');
  return Object.freeze({
    verified: true, chainId: qc.chainId, height: qc.height, round: qc.round,
    phase: qc.phase, blockHash: qc.blockHash, signatures: seen.size, quorum
  });
}

/** Assemble a certificate only after independently verifying all votes. */
export function assembleBftQC({ votes, committee }) {
  if (!Array.isArray(votes) || votes.length === 0) throw new TypeError('Votes required');
  const first = votes[0];
  const qc = {
    type: 'VOIN-BFT-QC-v1', chainId: first.chainId, height: first.height,
    round: first.round, phase: first.phase, blockHash: first.blockHash,
    votes: structuredClone(votes)
  };
  verifyBftQC({ qc, committee });
  return Object.freeze(qc);
}

/** A validator signs a timeout/view-change for a higher round, carrying its current precommit lock QC. */
export function createViewChange({ chainId, height, targetRound, lockedQC = null, committee, identity }) {
  if (lockedQC) {
    const verified = verifyBftQC({ qc: lockedQC, committee });
    if (verified.phase !== 'precommit' || verified.chainId !== chainId || verified.height !== height || verified.round >= targetRound)
      throw new Error('Lock QC does not justify this view change');
  }
  const payload = viewChangePayload({ chainId, height, targetRound, validatorAddress: identity.address, lockedQC });
  return { ...payload, lockedQC: lockedQC ? structuredClone(lockedQC) : null, signature: encode(identity.sign(bytes(payload))) };
}

/** Verify a quorum of signed view changes and derive the highest lock the next proposer must preserve. */
export function verifyViewChangeCertificate({ certificate, committee }) {
  const registry = validateCommittee(committee);
  if (!certificate || certificate.type !== 'VOIN-BFT-VIEW-CHANGE-CERT-v1' || !Array.isArray(certificate.messages) ||
      typeof certificate.chainId !== 'string' || !Number.isSafeInteger(certificate.height) || certificate.height < 1 ||
      !Number.isSafeInteger(certificate.targetRound) || certificate.targetRound < 1)
    throw new TypeError('Invalid view-change certificate');
  const seen = new Set(), locks = [];
  for (const message of certificate.messages) {
    const pk = registry.get(message.validatorAddress);
    if (!pk || seen.has(message.validatorAddress) || message.chainId !== certificate.chainId ||
        message.height !== certificate.height || message.targetRound !== certificate.targetRound)
      throw new Error('Invalid or duplicate view-change message');
    if (message.lockedQC) {
      const lock = verifyBftQC({ qc: message.lockedQC, committee });
      if (lock.phase !== 'precommit' || lock.chainId !== certificate.chainId ||
          lock.height !== certificate.height || lock.round >= certificate.targetRound)
        throw new Error('Invalid lock carried by view-change');
      locks.push(lock);
    }
    const payload = viewChangePayload(message);
    let valid = false;
    try { valid = verifyMessage(decode(message.signature, 'view-change signature'), bytes(payload), pk); }
    catch { valid = false; }
    if (!valid) throw new Error('Invalid view-change signature');
    seen.add(message.validatorAddress);
  }
  const quorum = quorumFor(registry.size);
  if (seen.size < quorum) throw new Error('View-change quorum not reached');
  locks.sort((a, b) => b.round - a.round);
  if (locks.length > 1 && locks[0].round === locks[1].round && locks[0].blockHash !== locks[1].blockHash)
    throw new Error('Conflicting locks at the same round');
  const highestLock = locks[0] ?? null;
  return Object.freeze({
    verified: true, chainId: certificate.chainId, height: certificate.height,
    targetRound: certificate.targetRound, signatures: seen.size, quorum,
    highestLock: highestLock ? Object.freeze({ round: highestLock.round, blockHash: highestLock.blockHash }) : null
  });
}

/** Conservative safety rule: a new-round proposer must preserve the highest certified lock. */
export function assertSafeBftProposal({ proposal, viewChangeCertificate, committee }) {
  const view = verifyViewChangeCertificate({ certificate: viewChangeCertificate, committee });
  if (proposal.chainId !== view.chainId || proposal.height !== view.height || proposal.round !== view.targetRound ||
      !/^[a-f0-9]{64}$/.test(proposal.blockHash)) throw new Error('Proposal does not match certified view');
  if (view.highestLock && proposal.blockHash !== view.highestLock.blockHash)
    throw new Error('Proposal violates highest certified lock');
  return Object.freeze({ safe: true, height: view.height, round: view.targetRound, blockHash: proposal.blockHash });
}
