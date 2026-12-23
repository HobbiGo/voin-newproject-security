#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
python3 - <<'PY'
import json,urllib.request,sys
for i,port in enumerate([26657,26658,26659,26660],1):
 try:
  with urllib.request.urlopen(f"http://127.0.0.1:{port}/status",timeout=4) as r: d=json.load(r)["result"]
  print(f"validator-{i}: id={d['node_info']['id']} height={d['sync_info']['latest_block_height']} catching_up={d['sync_info']['catching_up']}")
 except Exception as e:
  print(f"validator-{i}: unavailable: {e}"); sys.exit(1)
PY
