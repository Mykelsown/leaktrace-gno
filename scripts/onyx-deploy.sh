#!/usr/bin/env bash
# Deploys the realm to the Onyx testnet and puts demo data on it with real
# canaries from the AI service (DEPLOY.md steps 4 and 5).
#
# Needs: the AI service running against Onyx, e.g.
#   cd ai && GNO_RPC=https://rpc.onyx.testnets.gno.land:443 GNO_CHAIN_ID=onyx-1 npm start
# and a funded gnokey key (default name: leaktrace). A second funded key named
# "partner" is optional; with it the partner also signs a receipt and replies.
#
#   ./scripts/onyx-deploy.sh            # deploy + demo data
#   SKIP_DEPLOY=1 ./scripts/onyx-deploy.sh   # demo data only
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
export PATH="$PATH:$HOME/go/bin"
KEY=${KEY:-leaktrace}
PARTNER_KEY=${PARTNER_KEY:-partner}
R=${GNO_RPC:-https://rpc.onyx.testnets.gno.land:443}
CHAIN=${GNO_CHAIN_ID:-onyx-1}
WEB=${GNOWEB:-https://onyx.testnets.gno.land}
AI=${AI_URL:-http://localhost:8787}
DATA=${LEAKTRACE_DATA:-$ROOT/ai/data}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

addr() { gnokey list | grep " $1 (" | sed -E 's/.*addr: (g1[0-9a-z]+).*/\1/'; }
OWNER=$(addr "$KEY" || true)
[ -n "$OWNER" ] || { echo "no gnokey key named $KEY"; exit 1; }
PARTNER=$(addr "$PARTNER_KEY" || true)
P=gno.land/r/$OWNER/leaktrace
grep -q "\"$P\"" "$ROOT/realm/gnomod.toml" || { echo "realm/gnomod.toml is not set to $P"; exit 1; }
curl -sf "$AI/api/health" | grep -q "$P" || { echo "start the AI service with GNO_PKGPATH=$P (it defaults to it) against $R"; exit 1; }

read -rsp "Password for key $KEY: " PW; echo
PPW=""
if [ -n "$PARTNER" ]; then read -rsp "Password for key $PARTNER_KEY (enter to skip partner steps): " PPW; echo; [ -n "$PPW" ] || PARTNER=""; fi

FLAGS=(-gas-fee 1000000ugnot -broadcast -chainid "$CHAIN" -remote "$R" -insecure-password-stdin)
tx() { # tx <key> <password> <gas> <gnokey maketx args...>
  local key=$1 pw=$2 gas=$3; shift 3
  local out; out=$(printf '%s\n' "$pw" | gnokey maketx "$@" -gas-wanted "$gas" "${FLAGS[@]}" "$key" 2>&1) || { echo "$out" | tail -5; exit 1; }
  echo "$out" | grep -E "OK!|TX HASH" | tr '\n' ' '; echo
}
call() { local key=$1 pw=$2 func=$3; shift 3; local a=(); for x in "$@"; do a+=(-args "$x"); done
  tx "$key" "$pw" 30000000 call -pkgpath "$P" -func "$func" "${a[@]}"; }
post() { curl -sf -X POST "$AI$1" -H 'content-type: application/json' -d "$2"; }
# The partner's copy is released only after the partner wallet signs a
# one-time request on-chain: AcknowledgeCopy with
# sha256("leaktrace-copy-v1:" + copyHash + ":" + nonce). The same signature is
# the partner's receipt for that exact file.
partner_copy() { # partner_copy <vault license json> <chain license id> <out file>
  local lic=$1 cl=$2 out=$3 nonce copyh ticket code
  nonce=$(openssl rand -hex 32)
  copyh=$(jq -r .copyHash <<<"$lic")
  ticket=$(printf 'leaktrace-copy-v1:%s:%s' "$copyh" "$nonce" | sha256sum | cut -d' ' -f1)
  call "$PARTNER_KEY" "$PPW" AcknowledgeCopy "$cl" "$ticket"
  for _ in $(seq 1 15); do # 425 until the RPC shows the signed request
    code=$(curl -s -o "$out" -w '%{http_code}' "$AI/api/licenses/$(jq -r .id <<<"$lic")/copy.csv?nonce=$nonce")
    [ "$code" = 200 ] && break
    sleep 3
  done
  [ "$code" = 200 ] || { echo "copy download failed: HTTP $code"; exit 1; }
  [ "$(sha256sum "$out" | cut -d' ' -f1)" = "$copyh" ] || { echo "copy does not match its hash on record"; exit 1; }
  echo "partner signed for and downloaded copy ${copyh:0:12}..."
}

state() { # retries: query nodes can lag a block or two behind a fresh tx
  local raw=""
  for _ in 1 2 3 4 5 6; do
    raw=$(gnokey query vm/qeval -remote "$R" -data "$P.StateJSON()" 2>/dev/null | sed -n 's/^data: (\(.*\) string)$/\1/p') && [ -n "$raw" ] && break
    sleep 3
  done
  [ -n "$raw" ] || { echo "could not read the realm state" >&2; exit 1; }
  jq -r '.' <<<"$raw" | jq "$1"; }
# like state, but waits until the answer is not null (the tx's record shows up)
found() { local v; for _ in $(seq 1 10); do v=$(state "$1"); [ "$v" != "null" ] && { echo "$v"; return; }; sleep 3; done
  echo "timed out waiting for: $1" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

echo "owner   $OWNER"
echo "partner ${PARTNER:-<none, partner steps skipped>}"
echo "realm   $P"

if [ -z "${SKIP_DEPLOY:-}" ]; then
  step "4. deploy the realm"
  tx "$KEY" "$PW" 60000000 addpkg -pkgdir "$ROOT/realm" -pkgpath "$P"
fi
state '{datasets: (.datasets|length), licenses: (.licenses|length), reports: (.reports|length)}'

step "5a. register the dataset"
DS=$(jq -n --rawfile csv "$ROOT/sample-data/loan-applicants.csv" '{name:"Lagos loan applicants Q4", csv:$csv}' | post /api/datasets @-)
DSID=$(jq -r .id <<<"$DS"); HASH=$(jq -r .dataHash <<<"$DS"); ROWS=$(jq -r .rows <<<"$DS")
call "$KEY" "$PW" RegisterDataset "Lagos loan applicants Q4" "$HASH" "$ROWS"
CDS=$(found "[.datasets[] | select(.dataHash==\"$HASH\")][-1].id")
post "/api/datasets/$DSID/link" "{\"chainDatasetId\":$CDS}" >/dev/null && echo "dataset $CDS"

step "5b. issue licenses"
COURIER=${PARTNER:-g1vh7krmmzfua5xjmkatvmx09z37w34lsvd2mxa5}
L1=$(post "/api/datasets/$DSID/licenses" "{\"partner\":\"$COURIER\",\"label\":\"Courier Co\",\"canaries\":5}")
L2=$(post "/api/datasets/$DSID/licenses" "{\"partner\":\"g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5\",\"label\":\"Credit Bureau\",\"canaries\":5}")
for L in "$L1" "$L2"; do
  C=$(jq -r .commitment <<<"$L")
  call "$KEY" "$PW" IssueLicense "$CDS" "$(jq -r .partner <<<"$L")" "$(jq -r .label <<<"$L")" "$C"
  CL=$(found "[.licenses[] | select(.commitment==\"$C\")][0].id")
  post "/api/licenses/$(jq -r .id <<<"$L")/link" "{\"chainLicenseId\":$CL}" >/dev/null && echo "$(jq -r .label <<<"$L") -> license $CL"
done
CL1=$(state "[.licenses[] | select(.commitment==\"$(jq -r .commitment <<<"$L1")\")][0].id")
if [ -n "$PARTNER" ]; then
  step "5c. partner signs a one-time request on-chain and downloads their copy"
  partner_copy "$L1" "$CL1" "$TMP/copy.csv"
else
  # No partner key, so nobody can sign for the copy. To stage the demo leak,
  # the owner reads Courier Co's copy from its own local vault.
  step "5c. no partner key: staging the leak from the owner's local vault copy"
  cp "$DATA/files/$(jq -r --arg id "$(jq -r .id <<<"$L1")" '.licenses[] | select(.id==$id) | .copyFile' "$DATA/vault.json")" "$TMP/copy.csv"
fi

step "5d. the copy leaks and gets traced"
python3 - "$TMP/copy.csv" "$TMP/leak.csv" <<'PY'
import csv, sys
rows = list(csv.DictReader(open(sys.argv[1])))
with open(sys.argv[2], "w", newline="") as f:
    w = csv.writer(f)
    for i, r in enumerate(rows):
        if i % 4 == 0: continue
        p = r["phone"]
        w.writerow([r["email"].upper(), r["full_name"], "+234 " + p[1:4] + " " + p[4:], r["city"], r["loan_amount_ngn"]])
PY
mkdir -p "$DATA/paste-feed"
{ echo "fresh naija loan leads, 5k per 1000, dm"; cat "$TMP/leak.csv"; } > "$DATA/paste-feed/loan-leads-dec.txt"
cp "$TMP/leak.csv" "$ROOT/sample-data/demo-leak.csv"
M=$(jq -n --rawfile csv "$TMP/leak.csv" '{csv:$csv, source:"Paste site: loan-leads-dec.txt"}' | post "/api/datasets/$DSID/match" @-)
jq '{best: (.best | {label, matched, total, confidence})}' <<<"$M"

step "5e. file the leak report"
call "$KEY" "$PW" FileLeakReport "$(jq -r .draft.licenseId <<<"$M")" "$(jq -r .reveal.salt <<<"$M")" "$(jq -r .reveal.digests <<<"$M")" \
  "$(jq -r .draft.matched <<<"$M")" "$(jq -r .draft.confidence <<<"$M")" "$(jq -r .draft.evidenceHash <<<"$M")" \
  "$(jq -r .draft.source <<<"$M")" "$(jq -r .draft.note <<<"$M")"
RID=$(found "[.reports[] | select(.evidenceHash==\"$(jq -r .draft.evidenceHash <<<"$M")\")][-1].id")

if [ -n "$PARTNER" ]; then
  step "5f. partner replies"
  call "$PARTNER_KEY" "$PPW" RespondToReport "$RID" "We are checking our export logs."
fi

step "done"
state '{datasets: (.datasets|length), licenses: (.licenses|length), reports: (.reports|length)}'
echo "Home:    $WEB/r/$OWNER/leaktrace"
echo "Dataset: $WEB/r/$OWNER/leaktrace:dataset/$CDS"
echo "Report:  $WEB/r/$OWNER/leaktrace:report/$RID"
