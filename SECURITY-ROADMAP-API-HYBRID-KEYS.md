# VOIN API, Hybrid PQ Wallet, and Key Lifecycle Plan

**Status:** engineering design only. This document does not claim that API hardening, ML-DSA, backup/recovery, KMS/HSM, or production controls are implemented.

## 1. API authentication and endpoint protection

The legacy `server.js` is not safe for deployment: it contains a deterministic demo private key, fixed JWT secret and demo PIN, wildcard CORS, repository-root static serving, and a server-held transfer signer. Keep this server off public networks until replaced.

Required remediation, in order:

1. Remove the demo login and server-side transfer signing model. Users must authorize their own transaction; a backend must never silently sign from a shared demo key.
2. Load session-signing secrets from a secret manager or protected environment configuration; refuse startup when missing or weak. Rotate any demo values that may have been exposed.
3. Replace wildcard CORS with an exact origin allowlist. Reject unknown origins; do not use reflected arbitrary origins.
4. Remove `express.static('./')`; serve only a deliberately enumerated public directory and file types.
5. Apply authentication and wallet ownership authorization to every private endpoint. A valid JWT alone is not proof that the caller controls a wallet.
6. Validate request schemas, body size, content type, rate limits, expiry, issuer, audience, and token purpose. Use generic auth failures and security logging that never records tokens, PINs, seeds, or private keys.
7. Add tests for missing, malformed, expired, wrong-signature, wrong-audience, and wrong-wallet tokens; forbidden origins; path traversal/static leakage; oversized bodies; rate limiting; and unauthorized transfer attempts.

## 2. ECDSA to hybrid ECDSA + ML-DSA migration

### Cryptographic profile

- Keep the legacy secp256k1 ECDSA key as the continuity/ownership proof during migration.
- Add a standardized ML-DSA keypair using a vetted, maintained implementation conforming to FIPS 204. Do not write a signature algorithm or key-generation primitive in application code.
- Select and document the ML-DSA parameter set after interoperability, performance, implementation-support, and threat-model review. ML-DSA-65 is a candidate profile, not yet a final protocol decision.
- Give each key and signature an explicit algorithm identifier, protocol version, key epoch, and domain/context string.

### Migration transaction

A migration record should bind: chain ID, account ID, old public key, new ML-DSA public key, protocol version, key epoch, and a unique migration nonce.

The account owner must provide:
1. A valid ECDSA signature over the exact canonical migration record, proving control of the old key.
2. A valid ML-DSA proof-of-possession over the same record and context, proving possession of the new key.

Validators must reject duplicate migration nonces, wrong chain IDs, mismatched records, revoked keys, unknown algorithm identifiers, and downgrade attempts. The state transition must atomically mark the old key as legacy/restricted and register the new key. Recovery or lost-key migration requires a separate, policy-governed recovery process; it must not be bypassed by a server operator.

### Hybrid transaction verification

During the transition window, require both ECDSA and ML-DSA signatures for accounts marked hybrid. Bind both signatures to the same canonical transaction bytes and domain. Do not accept “either signature is enough” as the hybrid policy. Define explicit activation heights and a signed protocol configuration so an attacker cannot force downgrade to ECDSA-only.

Test vectors must cover valid dual signatures, either signature missing, either signature invalid, wrong context, cross-chain replay, key rotation, revoked keys, malformed encodings, and legacy account behavior before/after activation.

## 3. Backup, recovery, and key lifecycle

- Separate signing keys from credentials and from ordinary application data.
- Prefer hardware-backed or managed key custody for any future production signer; never store raw private keys in source control, logs, browser storage, or database rows.
- If encrypted software backup is used for testnet, use a vetted authenticated-encryption construction and a memory-hard KDF with versioned parameters; do not invent encryption formats. Keep recovery material separate from the encrypted backup.
- Define key states: generated, active, rotated, suspended, revoked, and destroyed. Every transition must be authenticated, audited, and bound to an account and key epoch.
- Recovery must require a documented multi-factor or multi-party policy, cooling-off/notification controls where appropriate, replay protection, and explicit revocation of the replaced key.
- Backups must be versioned, integrity-checked, encrypted, access-controlled, and periodically restored into an isolated test environment. A backup is not proven until a restore test succeeds.
- KMS/HSM integration must use least-privilege identities, key-use policies, audit logs, rotation procedures, and tested disaster recovery. No KMS/HSM is currently connected.

## 4. Acceptance gates

Do not mark these areas complete until evidence exists:

| Area | Required evidence |
|---|---|
| Async ledger tests | All async assertions awaited; isolated DB per test; deterministic cleanup |
| Atomic ledger | Debit, credit, and nonce commit together; rollback on failure; concurrent same-nonce and overspend tests |
| API | Automated authentication, authorization, CORS, static exposure, rate-limit, and input-validation tests |
| Hybrid PQ | Independent test vectors and negative tests using a vetted FIPS 204 implementation |
| Backup/recovery | Encrypted backup and successful isolated restore; rotation/revocation/recovery tests |
| Production readiness | Independent security and cryptographic review; operational monitoring and incident procedures |

## 5. Current limitations

The SQL.js ledger work is an in-process test implementation and does not establish multi-process or distributed database serializability. Atomicity tests must pass in CI before it is treated as a validated testnet component. The current wallet remains ECDSA-only and is not quantum-resistant. This plan is not a security certification.
