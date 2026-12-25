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

### Remediated in the development branch — legacy API demo credentials, CORS, static exposure, and server-side signer

`server.js` no longer contains a deterministic demo private key, fixed PIN, or hard-coded JWT secret. Startup fails closed unless `VOIN_JWT_SECRET` is provided with at least 32 bytes. Wildcard CORS and repository-root static serving were removed. Legacy PIN login and server-side transfer signing return HTTP 410; the transfer route never calls the ledger. Balance reads are scoped to the verified JWT wallet claim. See `API-SECURITY-IMPLEMENTATION.md`.

If the old literals were ever used outside disposable local testing, revoke/rotate affected values and review access logs; old Git history may still contain them.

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

## API security test result

The combined API, ledger, wallet, and validator CI passed on commit `e56780034f8ae342cc866de05f5e740ead708f7e` in [run 51775492104](https://github.com/HobbiGo/voin-newproject-security/actions/runs/51775492104). The API suite covers token validation, wallet ownership, CORS, static-file exposure, disabled legacy login/transfer, body size, and rate limiting. This is automated regression evidence, not an independent penetration test.

## Next safe engineering stages

1. Add a trusted identity provider and secure token issuance, refresh, and revocation; none is implemented in this API yet.
2. Design a user-held signed-transfer flow and add authorization tests; server-side demo signing remains disabled.
3. Move rate limiting to a shared gateway/store for multi-process deployment and complete TLS/deployment configuration.
4. Define a versioned transaction encoding and domain separation.
5. Implement a separately reviewed hybrid ECDSA + ML-DSA migration protocol using vetted cryptographic libraries.
6. Add key lifecycle, backup/recovery, authorization, and operational security tests.
7. Obtain independent review before any production deployment.

**Status:** wallet unit-test hardening started; broader wallet custody, transaction ledger, application API, and post-quantum work remain incomplete.
