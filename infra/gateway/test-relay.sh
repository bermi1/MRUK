#!/usr/bin/env bash
# Local test of the gateway Caddyfile: Caddy on 127.0.0.1 (plain HTTP) in front of a tiny fake upstream.
# Uses `caddy` from PATH, else downloads a pinned static binary into a temp dir. No root, no real secrets.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
CADDY_VERSION="${CADDY_VERSION:-2.8.4}"
GW_PORT="${GW_PORT:-18443}"
UP_PORT="${UP_PORT:-18444}"
TMP="$(mktemp -d)"
KEY="test-key-$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')"
PIDS=()
cleanup() { for p in "${PIDS[@]:-}"; do [ -n "$p" ] && kill "$p" 2>/dev/null || true; done; rm -rf "$TMP"; }
trap cleanup EXIT

CADDY="$(command -v caddy || true)"
if [ -z "$CADDY" ]; then
  echo "caddy not in PATH: downloading v$CADDY_VERSION to a temp dir"
  case "$(uname -m)" in x86_64) A=amd64 ;; aarch64|arm64) A=arm64 ;; *) echo "unsupported arch"; exit 1 ;; esac
  curl -fsSL -o "$TMP/caddy.tgz" "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/caddy_${CADDY_VERSION}_linux_${A}.tar.gz"
  tar -xzf "$TMP/caddy.tgz" -C "$TMP" caddy
  CADDY="$TMP/caddy"
fi

# Fake upstream: echoes the path, Host and headers it received as JSON.
cat > "$TMP/upstream.py" <<'PY'
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def _do(self):
        body = json.dumps({"method": self.command, "path": self.path, "host": self.headers.get("Host"),
                           "headers": {k.lower(): v for k, v in self.headers.items()}}).encode()
        self.send_response(200); self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    do_GET = do_POST = do_DELETE = _do
    def log_message(self, *a): pass
class S(HTTPServer):
    def handle_error(self, *a): pass
S(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
PY
python3 "$TMP/upstream.py" "$UP_PORT" & PIDS+=($!)

export GATEWAY_SITE="http://127.0.0.1:$GW_PORT" GATEWAY_KEY="$KEY" SELCOM_UPSTREAM="http://127.0.0.1:$UP_PORT" CADDY_ADMIN=off
"$CADDY" validate --config "$HERE/Caddyfile" --adapter caddyfile >/dev/null 2>&1
"$CADDY" run --config "$HERE/Caddyfile" --adapter caddyfile >"$TMP/caddy.log" 2>&1 & PIDS+=($!)

for _ in $(seq 1 40); do curl -fs "http://127.0.0.1:$GW_PORT/health" >/dev/null 2>&1 && break; sleep 0.25; done

fail=0
check() { # name expected actual
  if [ "$2" = "$3" ]; then echo "PASS $1"; else echo "FAIL $1: expected $2, got $3"; fail=1; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
B="http://127.0.0.1:$GW_PORT"

check "/health without key -> 200" 200 "$(code "$B/health")"
check "/health body is ok" ok "$(curl -s "$B/health")"
check "selcom without key -> 401" 401 "$(code "$B/selcom/v1/checkout/order-status?order_id=A1")"
check "selcom with wrong key -> 401" 401 "$(code -H 'X-Gateway-Key: nope' "$B/selcom/v1/checkout/order-status?order_id=A1")"
check "selcom with key -> 200" 200 "$(code -H "X-Gateway-Key: $KEY" "$B/selcom/v1/checkout/order-status?order_id=A1")"
check "azania with key -> 501" 501 "$(code -H "X-Gateway-Key: $KEY" "$B/azania/ping")"
check "azania without key -> 401" 401 "$(code "$B/azania/ping")"
head -c 300000 /dev/zero > "$TMP/big.bin"
check "oversize body -> 413" 413 "$(code -X POST -H "X-Gateway-Key: $KEY" --data-binary "@$TMP/big.bin" "$B/selcom/v1/x")"

RESP="$(curl -s -X POST -H "X-Gateway-Key: $KEY" -H 'Authorization: SELCOM abc' -H 'Content-Type: application/json' -d '{"order_id":"A1"}' "$B/selcom/v1/checkout/create-order-minimal?x=1")"
if python3 - "$RESP" "$UP_PORT" <<'PY'
import json, sys
r = json.loads(sys.argv[1]); port = sys.argv[2]
assert r["path"] == "/v1/checkout/create-order-minimal?x=1", r["path"]   # /selcom prefix stripped, query kept
assert r["host"] == f"127.0.0.1:{port}", r["host"]                        # upstream Host header
assert "x-gateway-key" not in r["headers"], "key leaked to upstream"      # stripped
assert r["headers"].get("authorization") == "SELCOM abc"                  # Selcom's own auth passes through
PY
then echo "PASS upstream saw stripped path, upstream Host, no X-Gateway-Key, Selcom Authorization intact"
else echo "FAIL upstream request check: $RESP"; fail=1; fi

# Upstream down -> 502, and the error log (which embeds the request) must still hold no headers.
kill "${PIDS[0]}" 2>/dev/null || true; sleep 0.5
check "upstream down -> 502" 502 "$(code -H "X-Gateway-Key: $KEY" -H 'Authorization: SELCOM abc' "$B/selcom/v1/x")"
sleep 0.3
if grep -q "$KEY" "$TMP/caddy.log"; then echo "FAIL gateway key found in caddy log"; fail=1; else echo "PASS key not in logs"; fi
if grep -q 'SELCOM abc' "$TMP/caddy.log"; then echo "FAIL Authorization found in caddy log"; fail=1; else echo "PASS Authorization not in logs"; fi

if [ "$fail" -eq 0 ]; then echo "ALL PASSED"; else echo "FAILED"; exit 1; fi
