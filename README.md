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
