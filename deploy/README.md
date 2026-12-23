# VOIN distributed testnet deployment prerequisites

This guide defines the four-process deployment contract. It does not contain credentials or real hostnames.

## Topology

Run four independent validator processes in four separately managed environments (prefer separate hosts / failure domains). Each gets its own persistent volume, validator identity, state directory, and unique public HTTPS endpoint.

| Node | Config | Required secret names | Network address |
|---|---|---|---|
| validator-1 | deploy/validators/validator-1.example.json | VOIN_VALIDATOR_1_PASSPHRASE, VOIN_KMS_KEY_REF_1 | Set VOIN_NODE_1_URL in deployment secret store |
| validator-2 | deploy/validators/validator-2.example.json | VOIN_VALIDATOR_2_PASSPHRASE, VOIN_KMS_KEY_REF_2 | Set VOIN_NODE_2_URL in deployment secret store |
| validator-3 | deploy/validators/validator-3.example.json | VOIN_VALIDATOR_3_PASSPHRASE, VOIN_KMS_KEY_REF_3 | Set VOIN_NODE_3_URL in deployment secret store |
| validator-4 | deploy/validators/validator-4.example.json | VOIN_VALIDATOR_4_PASSPHRASE, VOIN_KMS_KEY_REF_4 | Set VOIN_NODE_4_URL in deployment secret store |

The sample JSON files use reserved `.invalid` DNS names and are deliberately non-routable. Replace them only in each environment's deployment configuration. Never commit actual endpoints, key material, certificates, passphrases, API tokens, or connection strings.

## Database

Apply `migrations/001_testnet_transactional_ledger.sql` and then `migrations/002_postgres_testnet_ledger_adapter.sql` to a dedicated PostgreSQL TESTNET database. The second migration adds account state and the canonical block payload required by the node adapter. All block commit work must execute in one database transaction at SERIALIZABLE isolation:
1. Lock the chain metadata row with SELECT ... FOR UPDATE.
2. Verify expected next height and parent hash.
3. Insert block and ordered transaction references.
4. Update committed height/hash.
5. Commit; on serialization failure retry the whole transaction with bounded backoff.

The node can be started with `databaseUrlEnv: "VOIN_TESTNET_DATABASE_URL"` in its testnet config; set that environment variable only in the runtime secret store. `pqc/start-testnet-node.mjs` then uses `pqc/postgres-ledger.mjs` for durable account, mempool, block, and transaction state. The adapter uses a SERIALIZABLE transaction and locks the chain metadata row before checking height/parent and committing the block and account updates atomically. Serialization/deadlock errors are marked retryable; the caller must retry the entire commit operation with bounded backoff. This is an application-ledger integration prototype, not a complete distributed BFT consensus implementation. Run real PostgreSQL integration and multi-process crash-recovery tests before treating it as validated.

## HSM/KMS

The signer integration must call a provider API for ML-DSA-65 signing and keep private key material non-exportable. Persist only the opaque key reference and public key in application configuration/database. Add a startup self-test: sign a fixed testnet challenge, verify it locally against the registered public key, and fail closed on mismatch. Test key rotation with an explicit activation height and old-key revocation height. Recovery must restore access to the same protected key or perform an authorized key-rotation ceremony; do not export private keys into app files.

Provider compatibility must be checked per region, key spec, signing API and message-size mode. AWS KMS has documented ML-DSA-65 support in selected regions; Google Cloud KMS documents ML-DSA as well. Confirm regional availability and project policy before selecting the provider. [AWS](https://aws.amazon.com/about-aws/whats-new/2025/06/aws-kms-post-quantum-ml-dsa-digital-signatures/) · [Google Cloud](https://docs.cloud.google.com/kms/docs/digital-signatures)

## Secret injection

Store all secret values in the hosting provider's encrypted secret manager (or workload identity federation where supported). Inject at runtime; never put secrets in Git, JSON config, logs, chat, or build output. Rotate any credential that was accidentally exposed.

## Go-live gates

- Four distinct processes, four distinct validator identities and independently reachable addresses.
- mTLS or equivalent authenticated encrypted peer transport; persistent replay protection.
- Complete BFT state machine and durable anti-double-signing journal.
- Database adapter with serializable atomic block commit and crash-recovery tests.
- Real ML-DSA-65 KMS/HSM signing integration, rotation and recovery drills.
- Fault injection: crash, partition, delayed/reordered messages, equivocation, restart.
- Every node independently verifies identical finalized block hashes and transaction order.
- Independent cryptographic and protocol review.

The current runner in `pqc/start-testnet-node.mjs` is a single-node testnet process and currently uses the encrypted software keystore. This guide and SQL schema do not magically add BFT, KMS, or production deployment. Keep mainnet disabled.
