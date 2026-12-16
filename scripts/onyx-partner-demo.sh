#!/usr/bin/env bash
# Partner side of the demo on Onyx: a real second wallet takes a licensed copy,
# signs for it on-chain, the copy leaks, the owner traces it and files a report,
# and the partner answers it. Runs on top of onyx-deploy.sh (dataset 0 exists).
#
# Before running:
#   1. create the partner key in your own terminal (write the mnemonic down offline):
#        gnokey add partner
#   2. start the AI service against Onyx (same vault that registered dataset 0):
#        cd ai && GNO_RPC=https://rpc.onyx.testnets.gno.land:443 GNO_CHAIN_ID=onyx-1 npm start
#
#   ./scripts/onyx-partner-demo.sh
#
# If the partner has less than 10 GNOT, the owner sends it 50 GNOT first.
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
LABEL=${PARTNER_LABEL:-Swift Logistics}
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

addr() { gnokey list | grep " $1 (" | sed -E 's/.*addr: (g1[0-9a-z]+).*/\1/'; }
OWNER=$(addr "$KEY" || true)
PARTNER=$(addr "$PARTNER_KEY" || true)
[ -n "$OWNER" ] || { echo "no gnokey key named $KEY"; exit 1; }
[ -n "$PARTNER" ] || { echo "no gnokey key named $PARTNER_KEY; create it first: gnokey add $PARTNER_KEY"; exit 1; }
P=gno.land/r/$OWNER/leaktrace
curl -sf "$AI/api/health" | grep -q "$P" || { echo "start the AI service against $R first"; exit 1; }

DSID=$(curl -sf "$AI/api/datasets" | jq -r '[.[] | select(.chainDatasetId != null)][0].id // empty')
[ -n "$DSID" ] || { echo "the AI vault has no on-chain dataset; run onyx-deploy.sh first"; exit 1; }
CDS=$(curl -sf "$AI/api/datasets" | jq -r ".[] | select(.id==\"$DSID\") | .chainDatasetId")

read -rsp "Password for key $KEY: " PW; echo
read -rsp "Password for key $PARTNER_KEY: " PPW; echo

FLAGS=(-gas-fee 1000000ugnot -broadcast -chainid "$CHAIN" -remote "$R" -insecure-password-stdin)
tx() { local key=$1 pw=$2 gas=$3; shift 3
  local out; out=$(printf '%s\n' "$pw" | gnokey maketx "$@" -gas-wanted "$gas" "${FLAGS[@]}" "$key" 2>&1) || { echo "$out" | tail -5; exit 1; }
  echo "$out" | grep -E "OK!|TX HASH" | tr '\n' ' '; echo; }
call() { local key=$1 pw=$2 func=$3; shift 3; local a=(); for x in "$@"; do a+=(-args "$x"); done
  tx "$key" "$pw" 30000000 call -pkgpath "$P" -func "$func" "${a[@]}"; }
post() { curl -sf -X POST "$AI$1" -H 'content-type: application/json' -d "$2"; }
balance() { gnokey query "bank/balances/$1" -remote "$R" | sed -n 's/^data: "\([0-9]*\)ugnot"$/\1/p'; }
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

state() { local raw=""
  for _ in 1 2 3 4 5 6; do
    raw=$(gnokey query vm/qeval -remote "$R" -data "$P.StateJSON()" 2>/dev/null | sed -n 's/^data: (\(.*\) string)$/\1/p') && [ -n "$raw" ] && break
    sleep 3
  done
  [ -n "$raw" ] || { echo "could not read the realm state" >&2; exit 1; }
  jq -r '.' <<<"$raw" | jq "$1"; }
found() { local v; for _ in $(seq 1 10); do v=$(state "$1"); [ "$v" != "null" ] && { echo "$v"; return; }; sleep 3; done
  echo "timed out waiting for: $1" >&2; exit 1; }
step() { printf '\n== %s\n' "$*"; }

echo "owner   $OWNER"
echo "partner $PARTNER ($LABEL)"
echo "dataset $CDS"

step "1. fund the partner wallet"
B=$(balance "$PARTNER"); B=${B:-0}
if [ "$B" -lt 10000000 ]; then
  tx "$KEY" "$PW" 2000000 send -send 50000000ugnot -to "$PARTNER"
  for _ in $(seq 1 10); do B=$(balance "$PARTNER"); [ "${B:-0}" -ge 10000000 ] && break; sleep 3; done
fi
echo "partner balance: ${B}ugnot"

step "2. owner issues a license to the partner"
L=$(post "/api/datasets/$DSID/licenses" "{\"partner\":\"$PARTNER\",\"label\":\"$LABEL\",\"canaries\":5}")
C=$(jq -r .commitment <<<"$L")
call "$KEY" "$PW" IssueLicense "$CDS" "$PARTNER" "$LABEL" "$C"
CL=$(found "[.licenses[] | select(.commitment==\"$C\")][0].id")
post "/api/licenses/$(jq -r .id <<<"$L")/link" "{\"chainLicenseId\":$CL}" >/dev/null && echo "$LABEL -> license $CL"

step "3. partner signs a one-time request on-chain and downloads their copy"
partner_copy "$L" "$CL" "$TMP/copy.csv"
cp "$TMP/copy.csv" "$ROOT/sample-data/partner-copy.csv"

step "4. the copy leaks and gets traced"
python3 - "$TMP/copy.csv" "$TMP/leak.csv" <<'PY'
import csv, sys
rows = list(csv.DictReader(open(sys.argv[1])))
with open(sys.argv[2], "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["Name", "Phone", "E-mail", "Town"])
    for i, r in enumerate(rows):
        if i % 3 == 0: continue
        p = r["phone"]
        w.writerow([r["full_name"].upper(), "234" + p[1:], r["email"], r["city"]])
PY
mkdir -p "$DATA/paste-feed"
{ echo "logistics customer dump, verified numbers"; cat "$TMP/leak.csv"; } > "$DATA/paste-feed/logistics-dump.txt"
cp "$TMP/leak.csv" "$ROOT/sample-data/partner-leak.csv"
M=$(jq -n --rawfile csv "$TMP/leak.csv" '{csv:$csv, source:"Paste site: logistics-dump.txt"}' | post "/api/datasets/$DSID/match" @-)
jq '{best: (.best | {label, matched, total, confidence})}' <<<"$M"
[ "$(jq -r .draft.licenseId <<<"$M")" = "$CL" ] || { echo "the trace did not point at license $CL"; exit 1; }

step "5. owner files the leak report"
EH=$(jq -r .draft.evidenceHash <<<"$M")
call "$KEY" "$PW" FileLeakReport "$CL" "$(jq -r .reveal.salt <<<"$M")" "$(jq -r .reveal.digests <<<"$M")" \
  "$(jq -r .draft.matched <<<"$M")" "$(jq -r .draft.confidence <<<"$M")" "$EH" \
  "$(jq -r .draft.source <<<"$M")" "$(jq -r .draft.note <<<"$M")"
RID=$(found "[.reports[] | select(.evidenceHash==\"$EH\")][-1].id")
state ".reports[] | select(.id==$RID) | {id, licenseId, matched, confidence, verified}"

step "6. partner answers the report"
call "$PARTNER_KEY" "$PPW" RespondToReport "$RID" "Confirmed: an ex-contractor exported this file. Access revoked and the contractor reported."
found ".reports[] | select(.id==$RID) | .response | select(. != \"\")"

step "done"
echo "Dataset: $WEB/r/$OWNER/leaktrace:dataset/$CDS"
echo "Report:  $WEB/r/$OWNER/leaktrace:report/$RID"
