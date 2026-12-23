# VOIN testnet architecture decision (ADR-001)

**Status: proposed for implementation; not production-ready.**
**Scope:** free/local testnet first. No cloud resources are created by this change.

## Decision

Use a maintained, specification-backed BFT consensus engine (CometBFT is the candidate) as the consensus layer. Do not extend the in-process JavaScript simulator into a custom production consensus protocol. Keep VOIN transaction, account, wallet-migration, and application rules in a separate application process connected through the consensus engine's application interface.

This decision is conditional on a version-specific security review, compatibility proof, and successful local four-process tests before adoption. Pin the exact engine release and verify its documented protocol behavior before implementation.

## Four independent validators

The target topology is four OS processes with independent data directories, validator identities, ports, and signing endpoints:

| Process | Identity | P2P | RPC | Data |
|---|---|---:|---:|---|
| validator-1 | v1 | dedicated | private | data/v1 |
| validator-2 | v2 | dedicated | private | data/v2 |
| validator-3 | v3 | dedicated | private | data/v3 |
| validator-4 | v4 | dedicated | private | data/v4 |

For four validators, the intended Byzantine fault assumption is f=1 and a commit quorum is 3 of 4. A partition with fewer than three mutually participating validators must stop finalizing blocks. Do not expose validator RPC or signing endpoints to the public internet.

Each process must have:
- A unique persistent node identity and validator key reference.
- Its own data directory and process lifecycle.
- Authenticated peer communication and an explicit peer allowlist.
- Health, height, block-hash, and consensus-round observability.
- Startup verification of chain ID, genesis hash, validator-set hash, and key identity.

A four-container demo on one laptop proves process separation only; it does not prove independent-host resilience or production security.

## BFT safety and view changes

Delegate proposal, prevote/precommit (or the engine's equivalent), locking, round changes, quorum proofs, and safe recovery from higher rounds to the selected maintained consensus engine. Do not implement a second consensus state machine in the VOIN API.

Required invariants:
1. No block is reported committed by the application until the consensus engine supplies a valid commit proof for the configured validator set.
2. A validator never signs conflicting votes for the same height/round/step.
3. Round changes preserve the engine's highest valid lock / proof; a timeout alone is not permission to vote for an arbitrary proposal.
4. Duplicate, stale, replayed, malformed, or wrong-chain messages are rejected.
5. Membership changes are epoch-bound and require an explicit authenticated governance procedure.
6. With fewer than three validators available, the chain halts safely rather than reducing quorum.

Before implementation, map each invariant to the exact selected engine version's specification and tests. Any gap blocks testnet release.

## Transactional application database

Use PostgreSQL (or another database with equivalent durable ACID transactions) for application state. Do not use a file-exported sql.js database for concurrent validators.

The application must make block application idempotent and atomic. In one database transaction:
- Verify chain ID, height continuity, previous hash, and consensus commit proof.
- Insert the block and its certificate.
- Insert transaction outcomes with unique transaction hashes and deterministic indexes.
- Apply account/balance/state changes.
- Store the resulting state root and committed height/hash.
- Commit all changes together; rollback everything on any failure.

Use a unique constraint on block height and transaction hash. On restart, reconcile the database's committed height/hash against the consensus engine and replay only verified committed blocks. Never advance application state on an uncommitted proposal or vote.

## KMS/HSM signer boundary

Create a provider-neutral remote signer adapter. The consensus process must request signatures through a narrow authenticated interface; private key bytes must not be present in source code, environment files, application database rows, or logs.

Required adapter operations: public-key lookup, algorithm/key-version metadata, signing, health check, rotation, and auditable failure responses. Production mode must fail closed if the signer is unavailable or the returned key does not match the registered validator identity. No silent fallback to ephemeral/local keys.

The first local test may use clearly labelled disposable development keys. That is not KMS/HSM integration. A real KMS/HSM phase requires provider-specific documentation, IAM least privilege, key-policy review, audit-log verification, backup/rotation design, and a hardware-backed signing test.

## Post-quantum wallet and validator cryptography

Implement ML-DSA (NIST FIPS 204) as a separately versioned signature scheme after the consensus and signer interfaces are stable. Do not claim quantum resistance until the full transaction, wallet, storage, API, backup, and verification path is covered and independently reviewed.

Wallet migration contract:
- User proves control of the legacy ECDSA address by signing a domain-separated migration challenge.
- User signs the same challenge with the proposed ML-DSA private key.
- The chain verifies both signatures, chain ID, account, nonce, expiry, and algorithm identifiers.
- The account-to-new-key binding is recorded once, with replay protection and explicit key rotation/recovery rules.
- Never transmit or store either private key.

Validator consensus signatures and end-user wallet signatures are separate threat domains. Do not assume that adding ML-DSA wallet signatures automatically makes consensus quantum-resistant.

## Fault, recovery, and consistency test matrix

Run against four independent processes and, later, four independent hosts:
- Kill and restart each validator at every consensus phase.
- Stop one validator; verify the remaining three can progress.
- Stop two validators; verify no new block commits.
- Partition the network into 2+2 and verify neither side finalizes conflicting blocks.
- Inject delay, loss, duplication, reordering, and temporary disconnection.
- Restart a lagging validator and verify catch-up from authenticated committed history.
- Corrupt a local database/snapshot and verify startup fails closed or restores only from a verified checkpoint.
- Fill disk and interrupt writes; verify database atomicity and safe restart.
- Compare every node's height, block hash, app state root, and validator-set hash after recovery.

Acceptance requires zero conflicting committed hashes at the same height, deterministic application state, and eventual convergence after a quorum is restored. Save machine-readable test reports and logs with secrets redacted.

## Implementation sequence and release gates

| Stage | Deliverable | Gate |
|---|---|---|
| 1 | Pinned consensus engine; four isolated local processes and data directories | All four have unique identities and join the same test chain |
| 2 | Engine-backed BFT rounds, locks, commit proofs, and view changes | Protocol tests and partition tests pass; no custom bypass path |
| 3 | Transactional application database | Crash/restart tests prove atomic block + state commit |
| 4 | Remote signer interface, then real KMS/HSM | Hardware-backed signing, policy, audit, and fail-closed tests |
| 5 | Network chaos and recovery suite | Fault matrix passes reproducibly |
| 6 | Cross-node consistency verifier | All nodes converge on identical committed history and state roots |
| 7 | ML-DSA wallet envelopes and dual-signature migration | NIST-vector tests, replay/downgrade tests, independent crypto review |

No stage is considered complete because files or configuration were merely added. Each gate requires executed test evidence. No mainnet deployment, real funds, or paid cloud provisioning is authorized by this ADR.


## Protocol references to validate during implementation

- CometBFT's specification describes BFT state-machine replication and commits supported by more than two-thirds of validator voting power: https://github.com/cometbft/cometbft/blob/main/spec/README.md
- The ABCI++ application requirements distinguish candidate execution in `FinalizeBlock` from durable persistence in `Commit`; application state must be persisted during `Commit`: https://github.com/cometbft/cometbft/blob/main/spec/abci/abci%2B%2B_app_requirements.md
- The command-line guide documents local testnet initialization and notes that four validators are needed to tolerate one validator being unavailable: https://github.com/cometbft/cometbft/blob/main/docs/core/using-cometbft.md

These upstream documents are references, not evidence that VOIN has integrated or tested CometBFT. Pin and review a specific release before writing deployment configuration.
