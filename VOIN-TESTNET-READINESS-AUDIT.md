# VOIN Testnet Readiness Audit

Date: 2026-12-24
Scope: static review of the current `main` branch source. No cloud resources were provisioned and no live network or consensus tests were run.

## Executive status

**Not ready to operate as a blockchain testnet.** The current repository is a prototype/demo application with a single in-process node and a local SQLite-compatible database. It does not yet implement a replicated blockchain, validator quorum, BFT consensus, block commit protocol, or node synchronization.

The VOIN 14 dashboard must continue to be labelled as a blueprint/preview until each service is implemented and tested.

## Findings requiring attention

### Critical — hardcoded credentials and deterministic demo wallet
- `server.js` contains a hardcoded JWT signing secret, a deterministic private-key derivation, and a hardcoded PIN.
- The server signs transactions using one server-held demo wallet rather than an independently controlled user wallet.
- Action: remove these credentials from source, rotate any values that may have been used outside a disposable local demo, load secrets from a managed secret store/environment, and never commit real secrets.

### Critical — transaction processing is not a consensus commit
- `voin-node.js` validates and updates one local database directly.
- There is no block proposal, validator vote, quorum certificate, replicated log, commit index, or deterministic state-machine replication.
- Action: do not describe this code as a live blockchain or BFT network.

### High — database updates are not atomic as a transaction
- Sender state is persisted before recipient state. A process failure between those writes can leave balances inconsistent.
- There is no durable transaction journal or block-level atomic commit.
- Action: introduce database transactions and a commit/recovery journal before enabling transfers in any shared test environment.

### High — no multi-validator topology
- Startup creates one `VoinNode` instance. No four-validator membership, authenticated peer transport, validator identity registry, or quorum policy is present.
- Action: design four independently operated validator processes with authenticated transport and explicit membership/configuration versioning.

### High — API security configuration
- CORS currently permits every origin. The chat endpoint has no authentication or rate limiting. The transfer API uses a shared server wallet model.
- Action: allowlist trusted origins, authenticate and authorize each endpoint, add rate limits and request-size limits, and ensure transaction signing occurs in a client-controlled or properly isolated signer.

### High — chain/network separation
- The API constructs transactions with a mainnet-labelled chain ID even though the repository is being prepared for testnet work.
- Action: define distinct immutable chain IDs and genesis configurations for local development, testnet, and any future mainnet. Never reuse keys or state between networks.

### Medium — cryptographic migration is incomplete
- Transaction signatures currently use ECDSA/secp256k1 through the `elliptic` package. No ML-DSA/PQC transaction envelope, key registry, dual-signature migration proof, or algorithm negotiation is implemented in the reviewed files.
- Action: treat post-quantum support as a design and integration project; do not claim quantum resistance until standardized algorithms, protocol encoding, key lifecycle, interoperability, and independent cryptographic review are complete.

## Work that can proceed without paid cloud infrastructure

1. Write a protocol specification: transaction format, canonical serialization, chain ID, validator identity, block format, state root, commit certificate, and protocol version.
2. Define four-validator membership and a BFT state machine, including proposal, prepare/commit quorum, timeouts, view-change, equivocation handling, and restart recovery.
3. Define database invariants and atomic commit/replay behavior; add migration and backup/restore tests.
4. Define peer authentication, key rotation, audit logging, rate limits, and origin allowlists.
5. Specify a post-quantum migration path using standardized ML-DSA signatures, including the legacy-key ownership proof and new-key registration flow. Keep legacy and PQ keys explicitly versioned.
6. Build deterministic local integration tests that launch four isolated processes on one development machine. This is a local test harness only, not proof of production resilience.
7. Add fault-injection tests for process crash, delayed messages, dropped peer links, restart, duplicate messages, and conflicting proposals.
8. Verify all nodes converge on the same committed block height, block hashes, and state root after recovery.

## Acceptance gates before any public testnet

- Four validator processes run independently and have unique identities.
- A documented quorum rule is enforced; for a four-node BFT design tolerating one Byzantine validator, the protocol must require a quorum of three under the chosen protocol assumptions.
- View-change and leader replacement are tested under timeout and node failure.
- A block is committed only with a verifiable quorum certificate.
- State updates are atomic and recoverable after crashes.
- All healthy nodes converge to identical committed block hashes and state roots.
- Peer communication is authenticated and replay/equivocation protections are tested.
- Secrets are absent from repository history and runtime configuration is managed securely.
- Testnet uses its own chain ID, genesis, keys, and isolated data.
- PQ migration is reviewed and tested; no unsupported quantum-resistance claims are made.

## Important limitation

This document is a source-level readiness assessment, not a penetration test, formal verification, cryptographic audit, or proof that the application has passed runtime tests. The next implementation step should be a local four-process test harness and protocol design review. Do not provision paid infrastructure until the user explicitly authorizes it.
