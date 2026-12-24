# VOIN four-validator CometBFT testnet (local preparation)

This directory is an isolated **local testnet scaffold**. It does not start AWS resources,
does not connect to mainnet, and does not process real-value transactions.

## Design

- Four independent CometBFT validator homes: `build/node0` through `build/node3`.
- Each home has its own private-validator key, node key, config, and data directory.
- All four nodes share the generated testnet genesis and connect on a private Docker network.
- RPC ports are bound to loopback only; do not expose them publicly.
- The sample application is CometBFT's in-memory `kvstore`, not the VOIN transaction engine.

## Requirements

A computer with Docker Engine, Docker Compose, Go, and Git. This is not intended to run
on a tablet without Docker. Use an authorized adult's supervision for any cloud account
or paid infrastructure.

## Prepare

The test uses the pinned CometBFT release v0.38.27. Build its Linux binary and the
official localnode image first (from a separate working directory):

```bash
git clone --depth 1 --branch v0.38.27 https://github.com/cometbft/cometbft.git cometbft-src
cd cometbft-src
make build-linux
make build-docker-localnode
cd ..
mkdir -p testnet/cometbft/build
install -m 0755 cometbft-src/build/cometbft testnet/cometbft/build/cometbft
cd testnet/cometbft
bash init.sh
```

The GitHub Actions workflow performs these build steps automatically. The localnode
image is built from the pinned upstream source; it is not pulled as a pre-existing
Docker Hub image.

The script generates four validator homes under `build/`. Generated private keys and
node identities are local test artifacts and are excluded by `.gitignore`. Never commit
`build/`, copy these keys into production, or reuse them for another network.

## Start and inspect

```bash
docker compose up -d
docker compose ps
curl -s http://127.0.0.1:26657/status
curl -s http://127.0.0.1:26660/status
curl -s http://127.0.0.1:26662/status
curl -s http://127.0.0.1:26664/status
```

The four RPC endpoints correspond to node0–node3. Compare each response's chain ID,
latest block height, and latest block hash. A successful container start alone is not
proof of consensus or safety.

## Stop and reset

```bash
docker compose down
```

To regenerate identities from scratch, stop the network and remove only this local
testnet's generated `build/` directory, then run `./init.sh` again. This deletes the
local testnet's data.

## Quorum expectations

With four equal-power validators, CometBFT's greater-than-two-thirds voting-power
threshold requires three validators to make progress. Three of four should continue
consensus; two of four should not finalize new blocks. This is a safety/liveness test,
not a claim that a two-validator partition can commit.

## Explicit limitations

- This scaffold uses `kvstore` only to verify CometBFT networking and consensus.
- It does not integrate VOIN's existing JavaScript transaction validation or database.
- It does not implement a complete application-level BFT view-change protocol; CometBFT
  supplies its own consensus implementation.
- It does not implement KMS/HSM, production key custody, monitoring API, or ML-DSA.
- Post-quantum migration remains a separate design and verification workstream.
- No AWS provisioning or live deployment has occurred.
