#!/usr/bin/env bash
set -Eeuo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)/testnet/cometbft"
NODES="$ROOT/nodes"
RUN="$ROOT/run"
LOGS="$ROOT/logs"
EXPECTED_VERSION="0.38.27"

usage() {
  cat <<'USAGE'
VOIN disposable four-process CometBFT devnet (local machine only)

  scripts/cometbft-devnet.sh init
  scripts/cometbft-devnet.sh start [node0|node1|node2|node3]
  scripts/cometbft-devnet.sh stop [node0|node1|node2|node3]
  scripts/cometbft-devnet.sh status
  scripts/cometbft-devnet.sh verify

This is a consensus-engine smoke-test using CometBFT's built-in kvstore app.
It is NOT the VOIN application and must never handle real funds or secrets.
USAGE
}

need_bin() { command -v "$1" >/dev/null 2>&1 || { echo "Missing required command: $1" >&2; exit 1; }; }
valid_node() { [[ "${1:-}" =~ ^node[0-3]$ ]]; }
ports() {
  case "$1" in
    node0) P2P=26656; RPC=26657 ;;
    node1) P2P=26658; RPC=26659 ;;
    node2) P2P=26660; RPC=26661 ;;
    node3) P2P=26662; RPC=26663 ;;
    *) echo "Unknown node: $1" >&2; return 1 ;;
  esac
}
node_id() { cometbft show-node-id --home "$NODES/$1"; }

init() {
  need_bin cometbft
  need_bin python3
  local version
  version="$(cometbft version 2>&1 | head -n 1)"
  if [[ "$version" != *"$EXPECTED_VERSION"* ]]; then
    echo "Expected CometBFT v$EXPECTED_VERSION; found: $version" >&2
    echo "Install the pinned version before initializing this disposable network." >&2
    exit 1
  fi
  if [[ -e "$NODES/node0/config/genesis.json" ]]; then
    echo "Network already initialized at $NODES. Refusing to overwrite node keys or history." >&2
    exit 1
  fi
  mkdir -p "$NODES" "$RUN" "$LOGS"
  cometbft testnet --v 4 --n 0 --o "$NODES" --populate-persistent-peers --starting-ip-address 127.0.0.1
  echo "Generated four independent validator homes under $NODES."
  echo "Keep this directory private: it contains disposable validator private keys."
  echo "Do not commit nodes/, run/, or logs/."
}

start_one() {
  local node="$1" p2p rpc id peers other other_id other_p2p pidfile
  valid_node "$node" || { echo "Expected node0..node3" >&2; return 1; }
  [[ -f "$NODES/$node/config/genesis.json" ]] || { echo "Run init first." >&2; return 1; }
  ports "$node"; p2p="$P2P"; rpc="$RPC"
  pidfile="$RUN/$node.pid"
  if [[ -f "$pidfile" ]] && kill -0 "$(cat "$pidfile")" 2>/dev/null; then
    echo "$node already running (pid $(cat "$pidfile"))."; return 0
  fi
  id="$(node_id "$node")"
  peers=""
  for other in node0 node1 node2 node3; do
    [[ "$other" == "$node" ]] && continue
    ports "$other"; other_p2p="$P2P"; other_id="$(node_id "$other")"
    peers="${peers:+$peers,}$other_id@127.0.0.1:$other_p2p"
  done
  nohup cometbft node --home "$NODES/$node" --proxy_app=kvstore \
    --p2p.laddr="tcp://127.0.0.1:$p2p" \
    --rpc.laddr="tcp://127.0.0.1:$rpc" \
    --p2p.persistent_peers="$peers" \
    --p2p.addr_book_strict=false \
    --consensus.create_empty_blocks=true \
    >"$LOGS/$node.log" 2>&1 &
  echo "$!" > "$pidfile"
  echo "Started $node (pid $(cat "$pidfile"), P2P $p2p, RPC $rpc)."
}

stop_one() {
  local node="$1" pidfile pid
  valid_node "$node" || { echo "Expected node0..node3" >&2; return 1; }
  pidfile="$RUN/$node.pid"
  if [[ ! -f "$pidfile" ]]; then echo "$node has no recorded PID."; return 0; fi
  pid="$(cat "$pidfile")"
  if kill -0 "$pid" 2>/dev/null; then
    kill "$pid"
    for _ in {1..20}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.25
    done
    if kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid"; fi
    echo "Stopped $node."
  else
    echo "$node was already stopped."
  fi
  rm -f "$pidfile"
}

status() {
  need_bin curl
  need_bin python3
  for node in node0 node1 node2 node3; do
    ports "$node"
    if payload="$(curl --max-time 2 -fsS "http://127.0.0.1:$RPC/status" 2>/dev/null)"; then
      printf '%s ' "$node"
      python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; print("height="+r["sync_info"]["latest_block_height"], "hash="+r["sync_info"]["latest_block_hash"], "catching_up="+str(r["sync_info"]["catching_up"]))' <<<"$payload"
    else
      echo "$node OFFLINE"
    fi
  done
}

verify() {
  need_bin curl
  need_bin python3
  local first="" node payload identity height hash
  for node in node0 node1 node2 node3; do
    ports "$node"
    payload="$(curl --max-time 3 -fsS "http://127.0.0.1:$RPC/status")" || {
      echo "FAIL: $node is unavailable; all four nodes must be online for convergence check." >&2; return 1;
    }
    identity="$(python3 -c 'import json,sys; r=json.load(sys.stdin)["result"]; print(r["node_info"]["id"])' <<<"$payload")"
    height="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["sync_info"]["latest_block_height"])' <<<"$payload")"
    hash="$(python3 -c 'import json,sys; print(json.load(sys.stdin)["result"]["sync_info"]["latest_block_hash"])' <<<"$payload")"
    [[ "$identity" == "$(node_id "$node")" ]] || { echo "FAIL: $node identity does not match its generated key." >&2; return 1; }
    if [[ -z "$first" ]]; then first="$height:$hash"; fi
    [[ "$first" == "$height:$hash" ]] || { echo "FAIL: $node diverges (height=$height hash=$hash expected=$first)." >&2; return 1; }
    echo "PASS: $node identity=$identity height=$height hash=$hash"
  done
  echo "PASS: all four nodes report the same latest height and block hash."
}

case "${1:-}" in
  init) init ;;
  start)
    need_bin cometbft
    mkdir -p "$RUN" "$LOGS"
    if [[ -n "${2:-}" ]]; then start_one "$2"; else for n in node0 node1 node2 node3; do start_one "$n"; done; fi
    ;;
  stop)
    if [[ -n "${2:-}" ]]; then stop_one "$2"; else for n in node0 node1 node2 node3; do stop_one "$n"; done; fi
    ;;
  status) status ;;
  verify) verify ;;
  *) usage; exit 2 ;;
esac
