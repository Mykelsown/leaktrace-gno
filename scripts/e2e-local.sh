#!/usr/bin/env bash
# Full LeakTrace flow on a local gnodev chain, driven by gnokey + the AI
# service: register, license, acknowledge, leak, trace, wrong reveal fails,
# file report, partner reply, internet scan finds the paste.
#
# Needs: gnodev running (`gnodev local -no-watch -add-account <partner>=10000000000ugnot ./realm`),
# the AI service running against it (`cd ai && GNO_RPC=http://127.0.0.1:26657 npm start`),
# and two gnokey keys named owner (gnodev's test1 key) and partner.
#   GNOKEY_HOME=/path/to/keys ./scripts/e2e-local.sh
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
H=${GNOKEY_HOME:-$HOME/.config/gno}
R=${GNO_RPC:-127.0.0.1:26657}
P=${GNO_PKGPATH:-gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace}
AI=${AI_URL:-http://localhost:8787}
DATA=${LEAKTRACE_DATA:-$ROOT/ai/data}
FLAGS=(-gas-fee 1000000ugnot -gas-wanted 50000000 -broadcast -chainid "${GNO_CHAIN_ID:-dev}" -remote "$R" -home "$H" -insecure-password-stdin)
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

addr() { gnokey list -home "$H" | grep " $1 " | sed -E 's/.*addr: (g1[0-9a-z]+).*/\1/'; }
call() { local key=$1 func=$2; shift 2; local a=(); for x in "$@"; do a+=(-args "$x"); done
  echo "" | gnokey maketx call -pkgpath "$P" -func "$func" "${a[@]}" "${FLAGS[@]}" "$key" 2>&1; }
post() { curl -sf -X POST "$AI$1" -H 'content-type: application/json' -d "$2"; }
state() { gnokey query vm/qeval -remote "$R" -data "$P.StateJSON()" | sed -n 's/^data: (\(.*\) string)$/\1/p' | jq -r '.' | jq "$1"; }
step() { printf '\n== %s\n' "$*"; }

OWNER=$(addr owner); PARTNER=$(addr partner)
echo "owner $OWNER  partner $PARTNER"

step "upload the master file to the vault"
DS=$(jq -n --rawfile csv "$ROOT/sample-data/loan-applicants.csv" '{name:"Loan applicants Nov", csv:$csv}' | post /api/datasets @-)
DSID=$(jq -r .id <<<"$DS"); HASH=$(jq -r .dataHash <<<"$DS"); ROWS=$(jq -r .rows <<<"$DS")
echo "vault id $DSID, sha256 $HASH, $ROWS rows"

step "RegisterDataset on-chain"
call owner RegisterDataset "Loan applicants Nov" "$HASH" "$ROWS" | grep -E "OK!|panic|error" || true
CDS=$(state "[.datasets[] | select(.dataHash==\"$HASH\")][-1].id")
post "/api/datasets/$DSID/link" "{\"chainDatasetId\":$CDS}" >/dev/null && echo "linked to dataset $CDS"

step "prepare and issue two licenses"
L1=$(post "/api/datasets/$DSID/licenses" "{\"partner\":\"$PARTNER\",\"label\":\"Courier Co\",\"canaries\":5}")
L2=$(post "/api/datasets/$DSID/licenses" "{\"partner\":\"g1vh7krmmzfua5xjmkatvmx09z37w34lsvd2mxa5\",\"label\":\"Credit Bureau\",\"canaries\":5}")
for L in "$L1" "$L2"; do
  call owner IssueLicense "$CDS" "$(jq -r .partner <<<"$L")" "$(jq -r .label <<<"$L")" "$(jq -r .commitment <<<"$L")" | grep -E "OK!|panic" || true
  CL=$(state "[.licenses[] | select(.commitment==\"$(jq -r .commitment <<<"$L")\")][0].id")
  post "/api/licenses/$(jq -r .id <<<"$L")/link" "{\"chainLicenseId\":$CL}" >/dev/null && echo "$(jq -r .label <<<"$L") -> license $CL"
done
L1ID=$(jq -r .id <<<"$L1"); L2ID=$(jq -r .id <<<"$L2")
CL1=$(state "[.licenses[] | select(.commitment==\"$(jq -r .commitment <<<"$L1")\")][0].id")

step "the owner can't download the partner's copy"
curl -s -o /dev/null -w "without the partner's signed request: HTTP %{http_code}\n" "$AI/api/licenses/$L1ID/copy.csv"

step "partner signs a one-time request on-chain, then downloads the copy"
NONCE=$(openssl rand -hex 32)
COPYH=$(jq -r .copyHash <<<"$L1")
TICKET=$(printf 'leaktrace-copy-v1:%s:%s' "$COPYH" "$NONCE" | sha256sum | cut -d' ' -f1)
call partner AcknowledgeCopy "$CL1" "$TICKET" | grep -E "OK!|panic" || true
curl -sf "$AI/api/licenses/$L1ID/copy.csv?nonce=$NONCE" -o "$TMP/copy.csv"
[ "$(sha256sum "$TMP/copy.csv" | cut -d' ' -f1)" = "$COPYH" ] && echo "copy matches its hash on record"
state ".licenses[$CL1] | {label, ackHeight, copyHash}"

step "the copy leaks: columns renamed, phones reformatted, header dropped, rows sampled"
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
head -3 "$TMP/leak.csv"

step "trace it"
M=$(jq -n --rawfile csv "$TMP/leak.csv" '{csv:$csv, source:"paste-feed://loan-leads.txt"}' | post "/api/datasets/$DSID/match" @-)
jq '{mapper, headerless, best: (.best | {label, licenseId, matched, total, confidence}), note: .draft.note}' <<<"$M"

step "a wrong reveal (Credit Bureau's canaries against Courier Co's license) must fail"
L2SALT=$(jq -r '.licenses[] | select(.id=="'"$L2ID"'") | .salt' "$DATA/vault.json")
L2DIG=$(jq -r '.licenses[] | select(.id=="'"$L2ID"'") | .digests | join(",")' "$DATA/vault.json")
call owner FileLeakReport "$CL1" "$L2SALT" "$L2DIG" 2 90 "$(jq -r .evidenceHash <<<"$M")" "" "" | grep -oE "revealed canaries do not match this license" | head -1 || true

step "file the real report with the revealed canaries"
call owner FileLeakReport "$(jq -r .draft.licenseId <<<"$M")" "$(jq -r .reveal.salt <<<"$M")" "$(jq -r .reveal.digests <<<"$M")" \
  "$(jq -r .draft.matched <<<"$M")" "$(jq -r .draft.confidence <<<"$M")" "$(jq -r .draft.evidenceHash <<<"$M")" \
  "$(jq -r .draft.source <<<"$M")" "$(jq -r .draft.note <<<"$M")" | grep -E "OK!|panic" || true
RID=$(state '.reports | length - 1')

step "partner replies"
call partner RespondToReport "$RID" "We are checking our export logs." | grep -E "OK!|panic" || true
state ".reports[$RID] | {licenseId, matched, total, confidence, verified, response}"

step "Confirm data leak from internet (paste feed mirror)"
mkdir -p "$DATA/paste-feed"
{ echo "fresh naija loan leads, 5k per 1000, dm"; cat "$TMP/leak.csv"; } > "$DATA/paste-feed/loan-leads.txt"
post "/api/datasets/$DSID/scan" '{}' | jq '{verdict, summary, top: (.evidence[0].match | {label, matched, total, confidence})}'

step "gnoweb report page"
gnokey query vm/qrender -remote "$R" -data "$P:report/$RID" | sed -n '2,20p'
