#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

IMAGE="${COMETBFT_IMAGE:-cometbft/localnode}"

if ! command -v docker >/dev/null 2>&1; then
  echo "Docker Engine belum ditemukan. Script ini hanya menyiapkan testnet lokal." >&2
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "Docker Engine belum berjalan atau akses Docker tidak tersedia." >&2
  exit 1
fi
if [ -e build/node0/config/genesis.json ]; then
  echo "Direktori build/node0 sudah ada. Tidak menimpa kunci/data validator." >&2
  echo "Jika memang ingin reset, hentikan jaringan dan hapus build/ secara manual." >&2
  exit 1
fi

if [ ! -x build/cometbft ]; then
  echo "Binary CometBFT Linux tidak ditemukan di build/cometbft." >&2
  echo "Bangun CometBFT dan image localnode terlebih dahulu; lihat README.md." >&2
  exit 1
fi

mkdir -p build

docker run --rm \
  --volume "$SCRIPT_DIR/build:/cometbft" \
  "$IMAGE" \
  testnet --v 4 --o . --populate-persistent-peers \
  --starting-ip-address 192.168.77.2

for node in node0 node1 node2 node3; do
  config="build/$node/config/config.toml"
  if [ ! -f "$config" ]; then
    echo "Konfigurasi tidak ditemukan: $config" >&2
    exit 1
  fi
  # Make the node's RPC listener reachable from the host through loopback-only
  # Docker port mappings. P2P remains inside the private Docker network.
  sed -i.bak 's|laddr = "tcp://127.0.0.1:26657"|laddr = "tcp://0.0.0.0:26657"|' "$config"
  rm -f "${config}.bak"
done

echo "Empat home validator berhasil dibuat di $SCRIPT_DIR/build/."
echo "Periksa file lokal; jangan commit build/ karena berisi private keys."
echo "Jalankan: docker compose up -d"
