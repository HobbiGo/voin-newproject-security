# VOIN local CometBFT devnet (four processes)

Disposable local development network, not production. Four independent CometBFT processes use separate generated validator keys, node identities, genesis/configuration, and data directories. Pinned image: `cometbft/cometbft:v0.38.26`.

## Requirements
- Docker Engine + Docker Compose plugin
- Python 3
- curl

No AWS, credit card, cloud resource, or paid service is required.

## Initialize and start
From this directory:
```sh
bash scripts/init.sh
docker compose up -d
bash scripts/check.sh
```
The initializer refuses to overwrite existing `data/`. RPC is bound to loopback only:
- validator-1: http://127.0.0.1:26657
- validator-2: http://127.0.0.1:26658
- validator-3: http://127.0.0.1:26659
- validator-4: http://127.0.0.1:26660

Keys are disposable development secrets. Never reuse or commit them, and never expose RPC publicly. The generated data directory is git-ignored.

## Fault test
With all nodes running:
```sh
bash scripts/fault-test.sh
```
It checks that three validators continue advancing height after one is stopped; two validators do not advance height after a second is stopped; then the stopped nodes restart and all four converge on the same height and block hash.

If any assertion fails, preserve logs and report failure. This tests crash-stop availability, not malicious Byzantine behavior.

## Inspect / stop
```sh
docker compose ps
docker compose logs --tail=200
docker compose down
```
To reset this disposable chain, stop it and manually remove `data/`, then rerun initialization. This deletes local chain state.

## Limitations
- Four containers on one computer are not four independent machines or failure domains.
- This uses CometBFT's example application; it is not yet connected to VOIN transactions, wallet, or account state.
- No PostgreSQL, KMS/HSM, ML-DSA, production peer security, or external monitoring is integrated.
- A passing crash-stop test is not a complete BFT safety proof. Next: 2+2 network partition, consensus-phase restart tests, and independent review.
- Never use for real assets or mainnet.
