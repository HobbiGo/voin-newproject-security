# VOIN Distributed PQC Testnet — implementation boundary

This branch adds an isolated distributed-testnet foundation. It does not switch the legacy mainnet node or move balances.

## Modules
- `validator-keystore.mjs`: encrypted ML-DSA-65 software keystore (scrypt + AES-256-GCM, restrictive file mode); testnet only. Production must replace the signer with HSM/KMS-backed custody.
- `validator-selection.mjs`: deterministic committee and round-leader selection from a seed and registry snapshot. All nodes must agree on both inputs; registry governance and stake/eligibility rules are not implemented.
- `finality.mjs`: ML-DSA finality votes, 2f+1 certificate verification, and durable anti-double-vote journal.
- `peer-network.mjs`: signed JSON RPC, timestamp and nonce replay checks, HTTPS requirement for non-loopback peers. Deploy with mutual TLS, network ACLs, rate limits, monitoring, and persistent replay storage.
- `consensus-node.mjs`: persistent testnet state engine; block commit now verifies a 2f+1 finality certificate before state persistence.
- `start-testnet-node.mjs`: launches an isolated testnet node process using a JSON configuration file, encrypted validator keystore, local state path, validator registry, and peer allowlist.
- `voin-node.js`: adds `openPqcTestnet()` to the existing VOIN node entry point; it refuses any chain ID other than `voin-testnet-1` so the ECDSA mainnet ledger cannot be mixed with PQC testnet state.

## Important protocol status
The modules are building blocks, **not a complete Byzantine Fault Tolerant consensus implementation**. There is no complete proposer/prevote/precommit state machine, timeout/view-change, equivocation evidence, slashing, membership governance, quorum intersection proof across committee changes, or Byzantine network simulation. Deterministic leader rotation alone is not a consensus protocol.

The legacy `voin-node.js` and `validator.js` on `main` still process ECDSA/secp256k1 transactions and use the legacy SQLite account model. Do not send PQC envelopes to that path or treat it as PQC-ready. The PR branch's safe server disables legacy demo transaction routes; it does not activate the PQC testnet server.

## Before a distributed testnet
1. Wire finality certificates into block commit and ensure each validator persists its vote before signing.
2. Implement and formally specify a round-based BFT state machine with locks, prevote/precommit, timeout and view change.
3. Make peer replay protection, vote journal, block store, and state transition transactional and crash-safe.
4. Replace local software keystore with a dedicated HSM/KMS signer and audited access policy.
5. Add multi-process and multi-host integration tests, network partitions, message reordering, node restarts, Byzantine fault injection, and independent review.
6. Keep testnet chain ID and faucet balances isolated. No mainnet migration or activation.

## Run tests
`npm run test:pqc`
