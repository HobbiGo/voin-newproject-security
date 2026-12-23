# VOIN 14 — Integrated Technology Ecosystem

The repository includes a responsive VOIN 14 dashboard blueprint covering 14 planned services across four divisions.

- **Trust & Security:** Quantum, Shield, Identity, Vault
- **Intelligence:** AI, Oracle, Analytics
- **Digital Infrastructure:** Chain, Cloud, Connect
- **Real-World Services:** Track, Asset, Pay, Governance

See [VOIN14-ARCHITECTURE.md](./VOIN14-ARCHITECTURE.md) for the architecture, implementation principles, and phased roadmap.

## Post-quantum prototype

An isolated PQC prototype is available in `pqc/voin-pqc.mjs`:

- ML-KEM-768 (NIST FIPS 203) for key encapsulation/shared-secret establishment.
- ML-DSA-65 (NIST FIPS 204) for digital signatures.
- Automated checks: `npm run test:pqc`.

Install dependencies with `npm install` before running the tests. GitHub Actions runs the PQC prototype test suite on relevant pull requests and main-branch changes.

**Important:** This is an experimental application-layer prototype, not a production wallet or blockchain migration. ML-KEM does not authenticate the peer by itself. The existing ECDSA/secp256k1 wallet, transaction format, validators, nodes, explorer, bridges, and clients have not been migrated. Do not store generated secret keys in the repository. The dashboard remains a blueprint preview, not proof that all 14 services are operational. No quantum-resistance claim is made until end-to-end integration, interoperability testing, key lifecycle controls, and independent cryptographic review are complete.

## Testnet wallet migration and chain harness

- `pqc/wallet-pqc.mjs`: ephemeral ML-DSA-65 testnet wallet and versioned transaction v2.
- `pqc/wallet-migration.mjs`: dual-proof migration verifier; the legacy ECDSA wallet and new ML-DSA wallet must sign the same short-lived, chain-bound migration payload.
- `pqc/validator-pqc.mjs`: testnet transaction signature and schema verification.
- `pqc/testnet-chain.mjs`: in-memory testnet mempool, nonce/balance admission, versioned block hash/parent checks, and deterministic state execution.
- `test/**`: primitive, wallet, migration, chain, and restricted-server regression tests.

**Scope boundary:** the migration replay registry and chain state are in-memory prototypes, not durable consensus state. The chain harness does not implement validator quorum, finality, fork choice, peer-to-peer networking, persistent mempool, or reorganization handling. The existing production node remains ECDSA-only. Do not use this harness for real balances or production transactions.

## API security posture

The old server-side demo wallet, fixed PIN login, hardcoded JWT secret, wildcard CORS, and repository-wide static file serving have been removed from `server.js`. Legacy login, balance, and transfer demo endpoints return HTTP 410. The restricted API exposes only a health endpoint until client-side wallet authentication and audited transaction submission are implemented. Configure exact trusted browser origins using `CORS_ORIGINS`; see `.env.example`. Never put real secrets in `.env.example` or Git.

A committed local SQLite database was removed from this branch and database files are now ignored. This does not erase earlier Git history or deployment copies. Rotate any real credentials that may have been exposed, invalidate old sessions, scan the full repository history and deployment environment, and remove leaked history using a reviewed repository-maintenance procedure before production.

## PostgreSQL-backed PQC testnet ledger (experimental)

The isolated PQC node can use a dedicated PostgreSQL testnet database instead of its local JSON snapshot:
- Apply `migrations/001_testnet_transactional_ledger.sql` and `migrations/002_postgres_testnet_ledger_adapter.sql` to a dedicated testnet database.
- Set `VOIN_TESTNET_DATABASE_URL` in the node runtime secret store and set `databaseUrlEnv` to that variable name in the validator config.
- The node then loads account state, blocks, and pending transactions from PostgreSQL. Finalized block commits lock chain metadata and use a SERIALIZABLE database transaction for the block, transaction membership, account state, and chain height update.
- `npm run test:pqc` includes mock-pool tests for transaction boundaries. These tests do not replace testing against a real PostgreSQL instance, multiple node processes, or crash/recovery scenarios.

This is a testnet application-ledger adapter only. It does not complete the distributed BFT state machine, peer authentication, HSM/KMS signing, validator governance, or independent security review. It must not be used for mainnet or real balances.


## BFT quorum and safe view-change integration (experimental testnet)

- `pqc/bft-rounds.mjs` defines ML-DSA signed prevote/precommit messages bound to chain ID, height, round, phase, block hash, and validator identity.
- Quorum certificates verify distinct registered validator signatures and require `floor(2N/3)+1` votes (3 of 4 for the four-validator test profile).
- Signed view-change messages may carry a verified precommit lock QC. A view-change certificate requires quorum and derives the highest certified lock; the conservative proposal check refuses a conflicting block.
- `pqc/consensus-node.mjs` now accepts only a BFT precommit QC for the exact proposal hash, chain, and height; legacy finality certificates and bare vote arrays are rejected. Rounds above zero must also carry a valid view-change certificate, and the proposal must preserve the highest certified lock. The verified certificates are persisted with the block and passed to the PostgreSQL adapter.
- `test/bft-rounds.test.mjs` tests QC and view-change primitives. `test/consensus-bft-commit.test.mjs` tests the persistent node commit gate, later-round view-change requirement, and rejection of legacy finality bypass.

**Important scope boundary:** this is an integrated commit authorization gate plus protocol primitives, not a complete BFT state machine. It does not yet implement proposer rotation, network message scheduling, timeout handling, automated view-change orchestration, or a durable signer lock journal connected to every validator process. The conservative lock rule prioritizes safety and can halt progress if the locked proposal cannot be recovered. No runtime test, live four-validator test, partition test, crash-recovery test, or Byzantine simulation has been executed in this environment. Do not treat this as production consensus or mainnet readiness.

## Validator peer security hardening (experimental testnet)

- `pqc/peer-network.mjs`: signs the RPC method, exact path, sender identity, timestamp, nonce, and canonical payload digest with the registered validator ML-DSA identity.
- Rejects unknown identities, stale/mismatched requests, invalid signatures, duplicate nonces, malformed routes, oversized bodies, and duplicate peer registry entries.
- Uses a bounded, expiring in-process replay cache and emits optional structured security events for authentication failures, replay attempts, cache saturation, and handler failures.
- `test/peer-network-security.test.mjs` adds regression coverage for authenticated requests, tampered payloads, nonce replay, duplicate identities, and fail-closed replay-cache saturation.

**Limitations:** the replay cache and event callback are process-local; they do not provide cross-node durable replay state, Byzantine fault detection, validator slashing, or consensus evidence. The server uses Node's HTTP listener; remote deployment must terminate TLS and preferably mutual TLS at a trusted proxy with strict network policy. Peer public-key enrollment/rotation and production KMS/HSM integration remain separate work. These tests have been added but have NOT been executed in this environment.
