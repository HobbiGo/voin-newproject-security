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
 p=pathlib.Path(f"data/node{n}/config/config.toml"); s=p.read_text()
 def sub(pattern,repl,src,label):
  out,count=re.subn(pattern,repl,src,count=1)
  if count!=1: raise SystemExit(f"Cannot set {label} in {p}")
  return out
 s=sub(r'(?m)^laddr\s*=\s*".*"$','laddr = "tcp://0.0.0.0:26656"',s,"P2P")
 s=sub(r'(?m)^persistent_peers\s*=\s*".*"$',f'persistent_peers = "{os.environ["PEERS"]}"',s,"peers")
 m=re.search(r'(?ms)^\[rpc\]\s*\n(.*?)(?=^\[|\Z)',s)
 if not m: raise SystemExit(f"Missing rpc section in {p}")
 sec=sub(r'(?m)^laddr\s*=\s*".*"$','laddr = "tcp://0.0.0.0:26657"',m.group(1),"RPC")
 p.write_text(s[:m.start(1)]+sec+s[m.end(1):])
print("Four validator homes configured.")
PY
echo "Run: docker compose up -d"
