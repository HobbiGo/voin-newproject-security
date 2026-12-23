# Four-process CometBFT local devnet

**Purpose:** exercise four genuinely separate CometBFT OS processes, each with its own validator key, node home, database, P2P port, and RPC port. This is a local consensus smoke-test only.

## Pinned engine

This harness pins **CometBFT v0.38.27**. The v0.38 line provides ABCI++ and the v0.38.27 release includes the security fixes published for that patch line. Do not silently upgrade the binary; review release notes and update the pin deliberately.

Install instructions: https://github.com/cometbft/cometbft/blob/v0.38.27/docs/guides/install.md

Verify:

```sh
cometbft version
```

It must report v0.38.27.

## Requirements

- Linux, macOS, or WSL2 shell
- CometBFT v0.38.27 on PATH
- Python 3
- curl

No AWS, credit card, paid hosting, or Docker is required. All four validators run as independent processes on one computer. This validates process/data-directory separation, not independent-host resilience.

## Initialize and start

From the repository root:

```sh
bash scripts/cometbft-devnet.sh init
bash scripts/cometbft-devnet.sh start
bash scripts/cometbft-devnet.sh status
bash scripts/cometbft-devnet.sh verify
```

The init command calls CometBFT's `testnet` generator to create four validator homes with independent keys and a shared genesis. The launcher starts each process with a unique P2P/RPC port and persistent peer list. RPC binds only to loopback.

Ports:
- node0: P2P 26656, RPC 26657
- node1: P2P 26658, RPC 26659
- node2: P2P 26660, RPC 26661
- node3: P2P 26662, RPC 26663

The nodes use CometBFT's built-in `kvstore` example application so consensus can be exercised without pretending the VOIN transaction application already exists. The example app is not the VOIN state machine and is not suitable for real balances or funds.

## Fault exercises

1. Start all four and wait until their heights advance.
2. Stop one validator:

   ```sh
   bash scripts/cometbft-devnet.sh stop node3
   bash scripts/cometbft-devnet.sh status
   ```

   The remaining three should continue reaching commits. Restart node3 and wait for it to catch up:

   ```sh
   bash scripts/cometbft-devnet.sh start node3
   bash scripts/cometbft-devnet.sh verify
   ```

3. Stop two validators. The remaining two must not continue committing new blocks:

   ```sh
   bash scripts/cometbft-devnet.sh stop node2
   bash scripts/cometbft-devnet.sh stop node3
   bash scripts/cometbft-devnet.sh status
   ```

   Record the heights of node0 and node1, wait, then check again. They must not advance to new committed heights. Restart the stopped validators and verify convergence:

   ```sh
   bash scripts/cometbft-devnet.sh start node2
   bash scripts/cometbft-devnet.sh start node3
   bash scripts/cometbft-devnet.sh verify
   ```

These are manual exercises at this stage. Do not mark them passed until logs and before/after heights have been recorded.

## Inspect logs and stop

```sh
tail -f testnet/cometbft/logs/node0.log
bash scripts/cometbft-devnet.sh stop
```

Generated node keys, databases, logs, and PID files are local-only and must never be committed or shared. Do not reuse these disposable keys outside this test harness.

## What this does not prove

- Four separate hosts or geographically independent validators.
- VOIN application integration or transactional account/balance execution.
- Production-grade peer authentication, firewall policy, remote signer, KMS/HSM, or key rotation.
- ML-DSA validator signing or quantum-resistant consensus.
- Byzantine behavior under malicious validators, exhaustive network chaos, or production safety.
- A successful test run; the scripts must be executed on the user's machine and evidence reviewed.

A four-process local cluster is a first integration gate, not a production or mainnet release.
