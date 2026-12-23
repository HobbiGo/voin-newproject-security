# Local BFT foundation and integration plan

**Status: experimental local protocol model only. Not a production blockchain, not a real four-process network, and not a complete BFT implementation.**

## What is included in this branch

- Four named validator identities in a deterministic local simulator.
- A 3-of-4 quorum threshold, corresponding to the usual (2f+1) threshold for (n=3f+1), with (f=1).
- Signed Ed25519 vote objects in the simulator and a commit certificate check.
- View counter and quorum-gated view-change model.
- Per-validator append-only committed history files, written with temp-file + atomic rename.
- Recovery from a matching history held by at least three online validators.
- Tests for quorum refusal, view change, offline validator catch-up, restart, and history convergence.

The simulator uses one process and in-memory validator keys. It does not model Byzantine equivocation, authenticated peer networking, durable key storage, real timeout scheduling, or production crash-consistency. A view counter alone is not a complete PBFT/Tendermint-style view-change protocol. Do not deploy it or connect it to real funds.

## Required production protocol before testnet

1. Select and formally specify a protocol (e.g. a reviewed Tendermint-style BFT design); do not invent a hybrid consensus algorithm.
2. Define validator set, epoch, proposer selection, signed prevote/precommit (or equivalent), quorum certificate, lock/round rules, timeout rules, and safe view-change carrying the highest valid lock.
3. Authenticate every peer with mutual TLS and validator identity certificates. Protect against replay, equivocation, duplicate messages, stale epochs, and membership changes.
4. Commit a block only after validating a quorum certificate. Apply all state changes and persist block, certificate, transaction results, state root, and commit height in one database transaction.
5. On startup, replay only verified committed blocks. Reconcile a lagging node from a verified peer snapshot/checkpoint and then replay subsequent certified blocks.
6. Keep validator signing keys outside application source and ordinary database files. Define a signer interface with key IDs, algorithm IDs, sign/verify, health checks, rotation, audit trail, and fail-closed behavior. Integrate a real cloud KMS or HSM only after provider-specific threat modelling and hardware-backed tests.
7. Add chaos tests across four independent processes/hosts: kill -9, power loss, packet loss, delay, partition, duplicate/reordered messages, clock skew, disk-full, corrupted snapshots, and validator restart. Verify no conflicting commit at the same height and eventual convergence after quorum returns.

## Database commit contract

The production database schema should include:
- `blocks(height PRIMARY KEY, hash UNIQUE, previous_hash, chain_id, epoch, round, state_root, payload, certificate)`
- `transactions(tx_hash PRIMARY KEY, block_height, index_in_block, status, result)`
- `validator_sets(epoch PRIMARY KEY, membership_hash, config)`
- `consensus_locks(height, round, validator_id, block_hash, proof)`
- `commit_metadata(singleton PRIMARY KEY, committed_height, committed_hash)`

A single SQL transaction must insert the certified block, transaction outcomes, updated account state, state root, and commit metadata. Roll back all writes on any failure. Use a transactional database engine; the existing `sql.js` file export is not sufficient for concurrent production validator processes.

## KMS/HSM adapter contract

Implement a provider-neutral signer interface, not a fake KMS:
- `getPublicKey(keyId)`
- `sign(keyId, algorithm, digest)`
- `verify(publicKey, algorithm, digest, signature)`
- `healthCheck()`
- explicit key version, rotation, access policy, and audit event metadata.

The local development signer must be clearly labelled ephemeral. Production startup must fail closed if the configured KMS/HSM signer is unavailable or the key identity does not match the validator registry. Never silently fall back to local private keys.

## Post-quantum readiness

- Use NIST-standardized ML-DSA (FIPS 204) for new PQ signature support, subject to library/provider validation and independent cryptographic review.
- Version all public keys, signatures, transaction envelopes, and validator certificates with explicit algorithm identifiers.
- Specify a dual-control migration proof for legacy ECDSA wallet ownership and ML-DSA key registration; verify both signatures and bind the new key to the old account without exposing private keys.
- Plan hybrid transition only after protocol compatibility, signature-size, gas/fee, storage, hardware support, and downgrade-protection analysis.
- Do not call the chain quantum-resistant until end-to-end implementation and independent audit are complete.

## Run local model tests

```sh
node --test testnet/local-bft-simulator.test.js
```

These tests validate the simulator only. They are not evidence of production BFT safety or liveness.
