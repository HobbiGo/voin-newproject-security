# VOIN wallet and application security review

**Review scope:** source inspection of the current `feat/voin-four-validator-testnet` branch. This is a code review and automated test pass, not an independent penetration test, cryptographic audit, or production certification.

## Changes made in this branch

- Wallet signing key moved into a JavaScript private class field; it is no longer exposed as `wallet.signingKey`.
- Wallet credentials now require an explicit `pin` or `password` type and 8–128 characters.
- Credential verifier uses per-wallet random salt, scrypt, and timing-safe comparison.
- Wallet rejects invalid secp256k1 private scalars.
- Signed top-level transaction data is frozen to prevent accidental mutation after signing.
- Validator now requires decimal-string numeric fields and checks ECDSA scalar ranges plus low-S canonical signatures.
- Added wallet and validator security tests with a GitHub Actions workflow.

## Current automated result

The expanded wallet, validator, and asynchronous ledger workflow completed successfully in GitHub Actions run [51631505012](https://github.com/HobbiGo/voin-newproject-security/actions/runs/51631505012): 21 tests passed, 0 failed. This run includes isolated temporary databases, atomic sender debit + recipient credit + nonce increment, same-nonce concurrent submissions (exactly one accepted), simulated pre-transaction failure, and reopen/persistence verification. Earlier wallet-only checks also passed in runs 51607552594 and 51607540898. The CometBFT testnet workflow is separate; passing unit tests do not prove the entire VOIN application or network is secure.

## Follow-up implementation status

- `database.js` now exposes isolated SQL.js stores and an `applyTransfer` transaction that updates sender, recipient, and nonce together, then persists one database image via temporary-file rename.
- `voin-node.js` now performs cryptographic checks before delegating the ledger mutation to `applyTransfer`; fee accounting advances only after the ledger operation succeeds.
- `test/voin.test.js` is now fully asynchronous and uses a separate temporary database per test.
- `SECURITY-ROADMAP-API-HYBRID-KEYS.md` records the API hardening, ECDSA + ML-DSA migration, and backup/key-lifecycle design and acceptance criteria. These are design requirements, not implemented controls.
- The SQL.js approach is still a single-process test implementation. It is not evidence of multi-process/distributed serializability, production-grade crash durability, or database replication. A production ledger needs a transactional server database and independent failure testing.

## Findings requiring remediation before any production use

### High — legacy server contains hard-coded demo credentials and signing material

`server.js` defines a deterministic demo private key, a fixed JWT signing secret, and a fixed login credential in source. It also signs transfers using one server-side demo wallet. Do not deploy this server as a real wallet or payment service. If any of these values were ever used outside a disposable local demo, revoke/rotate them and review access logs.

### High — legacy HTTP server exposes too much and has weak browser boundaries

`server.js` enables wildcard CORS and serves the repository root as static content. This can expose files that should not be public, potentially including local database files or source artifacts. Replace with an explicit allowlist of public assets and a strict origin allowlist before running the server.

### High — transfer endpoint is not a user-controlled wallet flow

The legacy transfer route authenticates a fixed demo identity and signs server-side using the demo wallet. It does not demonstrate user-held key custody, client-side signing, per-account authorization, or secure transaction approval. Keep this route disabled for any real-value use.

### High — account updates are not an atomic ledger transaction

`voin-node.js` writes sender state and recipient state separately. `database.js` exports and rewrites the SQLite database file after each write. A crash between writes or concurrent requests can leave inconsistent state or create race conditions. Use a transactional database transaction that debits, credits, and increments nonce atomically, with concurrency control and durable commit semantics.

### Medium — existing transaction tests do not correctly await asynchronous operations

`test/voin.test.js` invokes asynchronous node/database methods from synchronous test callbacks without awaiting them. Those tests are not reliable evidence of transaction correctness and should be rewritten as async tests with isolated temporary databases.

### Medium — canonical transaction encoding needs a strict protocol definition

`canonicalizeAndHash` sorts only top-level object keys. Before protocol integration, define a versioned, schema-bound byte encoding with explicit integer, text, address, chain ID, nonce, and domain-separation rules. Reject unknown fields and ambiguous encodings before hashing and signing.

### High — post-quantum wallet support is not implemented

The current wallet uses ECDSA over secp256k1 through the `elliptic` package. There is no ML-DSA implementation, hybrid signature verification, post-quantum key lifecycle, or legacy-wallet migration flow in this wallet code. Do not describe the current wallet as quantum-resistant.

### Medium — key backup and custody are not implemented

The wallet currently holds its signing key in process memory. This change improves object-level encapsulation but does not provide encrypted-at-rest storage, secure backup/recovery, hardware-backed custody, KMS/HSM integration, or protection from a compromised host.

## Next safe engineering stages

1. Rewrite the async transaction tests and isolate each test database.
2. Implement atomic debit/credit/nonce updates and concurrency tests.
3. Remove or disable the legacy demo transfer/login server path; replace secrets with environment-managed configuration and secure session handling.
4. Define a versioned transaction encoding and domain separation.
5. Design a separately reviewed hybrid ECDSA + ML-DSA migration protocol; do not invent or ship cryptographic primitives.
6. Add key lifecycle, backup/recovery, authorization, and operational security tests.
7. Obtain independent review before any production deployment.

**Status:** wallet unit-test hardening started; broader wallet custody, transaction ledger, application API, and post-quantum work remain incomplete.
