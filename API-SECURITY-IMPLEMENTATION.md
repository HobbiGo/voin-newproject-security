# VOIN API Security Implementation

**Branch:** `feat/voin-four-validator-testnet`  
**Scope:** local/testnet API hardening and automated regression tests. Not a production security certification.

## Implemented in `server.js`

- Removed deterministic server-side demo private key, fixed demo PIN, and hard-coded JWT secret.
- Server startup fails closed unless `VOIN_JWT_SECRET` is configured with at least 32 bytes.
- JWT verification is restricted to HS256 and checks issuer `voin-api`, audience `voin-client`, expiration, and a bounded wallet claim.
- Balance access is scoped to the wallet claim in the verified bearer token; query parameters cannot select another wallet.
- Added an explicit wallet-path authorization check for `/api/wallets/:wallet/balance`.
- Legacy PIN login returns HTTP 410. It does not mint a token.
- Legacy server-side transfer signing returns HTTP 410. It never invokes the ledger transaction method.
- Removed wildcard CORS and all repository-root static file serving. No source, database, or environment files are intentionally exposed.
- Added strict JSON parsing with a 16 KiB body limit, basic per-IP API rate limiting, and baseline response headers.
- Server startup is guarded by `require.main === module`; importing the module for tests does not open a listener.

## Required runtime configuration

Set `VOIN_JWT_SECRET` through a secret manager or protected environment configuration; never commit it or send it in chat. Configure `VOIN_ALLOWED_ORIGINS` as a comma-separated exact origin allowlist, for example `https://app.example.test`. The token issuer must create short-lived HS256 tokens with issuer `voin-api`, audience `voin-client`, and a wallet claim. No token-issuing endpoint is provided by this API.

Do not use a shared server-held wallet to sign user transfers. A future transfer flow must verify a user-authorized transaction signature against the wallet identity and protocol rules; this branch deliberately disables the old server-side signer.

## Automated API coverage

`test/api-security.test.js` covers:
- Missing/short JWT secret blocks startup.
- Health response security headers and no Express version header.
- Missing, malformed, expired, wrong-issuer, and wrong-audience tokens.
- Wallet-scoped balance access and cross-wallet denial.
- Allowed/blocked CORS origins and preflight.
- Source, database, and secret-file paths are not served.
- Legacy login disabled.
- Transfer without authentication rejected; authenticated legacy transfer disabled without ledger invocation.
- Oversized JSON rejected and API rate limit enforced.

The complete API + ledger + wallet + validator workflow passed on commit `e56780034f8ae342cc866de05f5e740ead708f7e`: [GitHub Actions run 51775492104](https://github.com/HobbiGo/voin-newproject-security/actions/runs/51775492104).

## Important limitations / remaining work

- There is no identity provider or secure token issuance/refresh/revocation service yet. The API only verifies tokens issued by a separately trusted issuer.
- The in-memory rate limiter is per process; production should enforce limits at a trusted gateway and/or shared store.
- CORS is a browser boundary, not authentication; non-browser clients must still pass authorization.
- No user-held signed transfer endpoint exists yet. It is intentionally disabled until a reviewed transaction authorization flow is implemented.
- Configure HTTPS/TLS and deployment secrets at the hosting layer. Do not expose the service publicly without deployment review.
- Historical commits may still contain the old demo literals. If they were ever used outside disposable tests, rotate/revoke affected credentials and inspect access logs.
- Passing CI is not a penetration test or production certification.
