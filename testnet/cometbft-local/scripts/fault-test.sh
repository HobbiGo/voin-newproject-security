#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
height() { curl -fsS "http://127.0.0.1:$1/status" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["sync_info"]["latest_block_height"])'; }
wait_greater() {
 local port="$1" old="$2" now
 for _ in $(seq 1 30); do
  now="$(height "$port" 2>/dev/null || echo 0)"
  if [ "$now" -gt "$old" ]; then echo "$now"; return 0; fi
  sleep 1
 done
 echo "Timed out waiting for block height to advance" >&2; return 1
}
echo "[1/5] Check all validators"; bash scripts/check.sh
H0="$(height 26657)"
echo "[2/5] Stop validator-4; three should continue"
docker compose stop validator-4
H1="$(wait_greater 26657 "$H0")"
echo "PASS: height advanced $H0 -> $H1 with 3/4"
echo "[3/5] Stop validator-3 too; two must halt"
docker compose stop validator-3
sleep 3; H2="$(height 26657)"; sleep 8; H3="$(height 26657)"
if [ "$H3" -gt "$H2" ]; then echo "FAIL: height advanced with only 2/4 ($H2 -> $H3)" >&2; exit 1; fi
echo "PASS: height stayed $H2 with 2/4"
echo "[4/5] Restart validators 3 and 4"
docker compose start validator-3 validator-4
wait_greater 26657 "$H3" >/dev/null
echo "[5/5] Wait for all nodes to converge and compare block hash"
for _ in $(seq 1 30); do
 heights=(); for port in 26657 26658 26659 26660; do heights+=("$(height "$port" 2>/dev/null || echo 0)"); done
 min="$(printf '%s\n' "${heights[@]}" | sort -n | head -1)"
 max="$(printf '%s\n' "${heights[@]}" | sort -n | tail -1)"
 [ "$min" -gt 0 ] && [ "$min" = "$max" ] && break
 sleep 1
done
if [ "$min" != "$max" ] || [ "$min" = 0 ]; then echo "FAIL: heights differ: ${heights[*]}" >&2; exit 1; fi
hashes=()
for port in 26657 26658 26659 26660; do hashes+=("$(curl -fsS "http://127.0.0.1:$port/block?height=$min" | python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["block_id"]["hash"])')"); done
for h in "${hashes[@]}"; do [ "$h" = "${hashes[0]}" ] || { echo "FAIL: hashes differ at height $min" >&2; exit 1; }; done
echo "PASS: all four nodes agree at height $min, hash ${hashes[0]}"
echo "Crash-stop test complete; this is not a Byzantine adversary or production audit."
