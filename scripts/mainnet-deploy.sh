#!/usr/bin/env bash
# Deploys the realm to Gno.land mainnet (gnoland-1) with the same key used on
# the Onyx testnet, so the realm path stays gno.land/r/<owner address>/leaktrace.
#
#   ./scripts/mainnet-deploy.sh
#
# gnokey simulates the transaction before broadcasting, so a failing deploy
# costs nothing. The storage deposit is capped with -max-deposit.
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
export PATH="$PATH:$HOME/go/bin"
KEY=${KEY:-leaktrace}
R=https://rpc.gno.land:443
CHAIN=gnoland-1
MAX_DEPOSIT=${MAX_DEPOSIT:-20000000ugnot}

OWNER=$(gnokey list | grep " $KEY (" | sed -E 's/.*addr: (g1[0-9a-z]+).*/\1/')
[ -n "$OWNER" ] || { echo "no gnokey key named $KEY"; exit 1; }
P=gno.land/r/$OWNER/leaktrace
grep -q "\"$P\"" "$ROOT/realm/gnomod.toml" || { echo "realm/gnomod.toml is not set to $P"; exit 1; }

balance() { gnokey query "bank/balances/$OWNER" -remote "$R" | sed -n 's/^data: "\(.*\)"$/\1/p'; }

echo "chain    $CHAIN"
echo "owner    $OWNER"
echo "realm    $P"
echo "balance  $(balance)"
echo "deposit  at most $MAX_DEPOSIT"
echo

printf 'Password for key %s: ' "$KEY"; read -rs PW; echo
printf '%s\n' "$PW" | gnokey maketx addpkg \
  -pkgdir "$ROOT/realm" -pkgpath "$P" \
  -gas-fee 1000000ugnot -gas-wanted 80000000 -max-deposit "$MAX_DEPOSIT" \
  -broadcast -chainid "$CHAIN" -remote "$R" -insecure-password-stdin "$KEY"
unset PW

echo
echo "balance  $(balance)"
echo "realm    https://gno.land/r/$OWNER/leaktrace"
