# VOIN Security Hardening and Testnet Protocol Plan

## Implemented testnet-only components
- Dual-proof migration: legacy ECDSA/secp256k1 key signs a domain-separated migration payload and new ML-DSA-65 wallet signs the exact same bytes. Payload binds chain, old public key, new public key/address, nonce, and expiry (maximum 15 minutes).
- Migration verifier rejects invalid proofs, expired challenges, wrong chain, reused nonce, and repeat migration of the same legacy public key.
- Testnet chain harness includes PQC transaction verification, mempool admission, nonce/fee/balance checks, versioned block envelopes, parent/hash validation, and deterministic block execution.

## Critical limitations
- Migration replay state and testnet chain state are in-memory only. This is not a persistent atomic ledger or production consensus.
- There is no validator quorum, block proposer authentication, fork choice, finality, peer-to-peer protocol, durable mempool, reorg handling, or production database transaction.
- Existing production node and ECDSA validator remain separate and unchanged. Do not enable PQC transaction envelopes on mainnet.
- Old wallet key material must remain under the user's control. The server receives public keys and proofs only, never private keys or seed phrases.

## Server hardening
The API server must not contain demo private keys, demo PINs, hardcoded JWT secrets, wildcard CORS, or a static-file mount exposing the repository. Login/signing/transfer demo routes are disabled until a proper client-side wallet challenge flow and production authorization are implemented. Runtime secrets must come from managed environment/secret storage and be rotated if ever exposed.

## Production audit gates
1. Remove and rotate any previously exposed secrets; scan full Git history and deployment environment.
2. Replace local SQLite file state with a durable transactional database and atomic balance/nonce/migration updates.
3. Complete threat model, protocol specification, serialization/domain separation review, key custody/recovery/rotation, rate limits, abuse controls, monitoring, backups, and incident response.
4. Add NIST known-answer tests, cross-implementation vectors, fuzz/property tests, differential tests, load tests, adversarial mempool/block tests, replay/downgrade tests, and multi-node consensus tests.
5. Commission independent cryptographic protocol and application security audits; remediate all critical/high findings and repeat tests before any mainnet activation.
6. Use a staged testnet rollout, explicit protocol version activation height, validator quorum upgrade, rollback plan, and user migration communication.