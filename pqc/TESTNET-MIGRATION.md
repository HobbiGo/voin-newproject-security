# VOIN PQC testnet wallet and transaction v2

Status: isolated testnet prototype only. Not connected to production node or mainnet.

## Implemented boundary
- pqc/wallet-pqc.mjs creates an ephemeral ML-DSA-65 wallet and signs canonical version-2 testnet transactions.
- pqc/validator-pqc.mjs verifies ML-DSA signatures, sender/public-key binding, schema, chain/network identifiers, and sequential nonce in an in-memory test harness.
- The transaction domain is fixed to testnet, chainId voin-testnet-1, version 2, algorithm ML-DSA-65.
- Secret keys remain in memory in this prototype. No export, persistence, seed phrase, recovery, HSM, or production custody is implemented.

## Legacy wallet migration design gate
The existing wallet uses ECDSA/secp256k1. Do not overwrite or silently convert legacy keys. A migration protocol must require the old key to sign a domain-separated migration challenge and the new ML-DSA key to sign acceptance of the same challenge and destination PQC address. Bind chain ID, account identifier, expiry, unique migration nonce, and protocol version in both proofs. Verify both proofs in an explicitly activated migration-aware testnet validator, record a one-way key transition, and reject duplicate/replayed claims. Never send private keys or seed phrases to a server, logs, Git, or a migration service.

This dual-proof migration flow is not yet implemented or validated. Do not move production funds or balances with this prototype.

## Production integration boundary
The existing voin-node.js and validator.js still validate ECDSA/secp256k1. They have deliberately not been changed. Mainnet must not accept this testnet envelope until serialization, state transition, fee/nonce rules, mempool, block encoding, consensus, all nodes, explorers, bridges, and wallet clients have a reviewed protocol upgrade.

## Required gates
Run PQC and legacy regression tests; add known-answer/interoperability vectors and fuzz/property tests; implement dual-proof migration and recovery/key rotation; implement versioned block/mempool support on a separate testnet; run multi-validator consensus and replay/downgrade tests; complete independent cryptographic and application security audits before production.