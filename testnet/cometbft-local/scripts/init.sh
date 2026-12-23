#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=cometbft/cometbft:v0.38.26
command -v docker >/dev/null
docker compose version >/dev/null
if [ -e data ]; then echo "data/ already exists; refusing to overwrite" >&2; exit 1; fi
mkdir -p data
docker pull "$IMAGE"
docker run --rm -v "$(pwd)/data:/out" "$IMAGE" testnet --v 4 --o /out
for n in 0 1 2 3; do test -f "data/node$n/config/config.toml"; done
IDS=()
for n in 0 1 2 3; do IDS[$n]="$(docker run --rm -v "$(pwd)/data/node$n:/cometbft" "$IMAGE" show-node-id --home /cometbft)"; done
PEERS=""
for n in 0 1 2 3; do
  [ -z "$PEERS" ] || PEERS+=","
  PEERS+="\${IDS[$n]}@validator-$((n+1)):26656"
done
export PEERS
python3 - <<'PY'
import os,pathlib,re
for n in range(4):
 p=pathlib.Path(f"data/node{n}/config/config.toml")
 s=p.read_text()
 def update_section(section,key,value):
  global s
  m=re.search(rf'(?ms)^\[{section}\]\s*\n(.*?)(?=^\[|\Z)',s)
  if not m: raise SystemExit(f"Missing [{section}] in {p}")
  body,count=re.subn(rf'(?m)^{key}\s*=\s*".*"$',f'{key} = "{value}"',m.group(1),count=1)
  if count!=1: raise SystemExit(f"Missing {key} in [{section}] of {p}")
  s=s[:m.start(1)]+body+s[m.end(1):]
 update_section("p2p","laddr","tcp://0.0.0.0:26656")
 update_section("rpc","laddr","tcp://0.0.0.0:26657")
 peers,count=re.subn(r'(?m)^persistent_peers\s*=\s*".*"$',f'persistent_peers = "{os.environ["PEERS"]}"',s,count=1)
 if count!=1: raise SystemExit(f"Missing persistent_peers in {p}")
 p.write_text(peers)
print("Four validator homes configured.")
PY
echo "Run: docker compose up -d"
