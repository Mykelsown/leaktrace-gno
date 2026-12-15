# Deploy LeakTrace tonight

Goal: realm live on the Gno.land testnet and the build submitted on DoraHacks before Dec 16, 01:00 UTC (2 AM Lagos), to be in line for the final free mainnet GNOT batch. Aim for 1 AM Lagos so there is time for screening.

Network details, confirmed on the Gno.land networks page (https://docs.gno.land/resources/gnoland-networks/) on Dec 15:

- Testnet: Onyx, chain ID `onyx-1`, RPC `https://rpc.onyx.testnets.gno.land:443`, has a faucet
- Mainnet: chain ID `gnoland-1`, RPC `https://rpc.gno.land:443`, no faucet

## 1. Install the tools

```bash
git clone https://github.com/gnolang/gno.git
cd gno
make install          # installs gno, gnokey and gnodev into $GOPATH/bin
```

## 2. Make one key and keep it

The rules say mainnet must be deployed with the same key that deployed on testnet, so use one key for both.

```bash
gnokey add leaktrace
gnokey list           # copy your g1... address
```

Write the mnemonic down offline. Never paste it anywhere.

Get testnet GNOT at https://faucet.gno.land (pick the current testnet).

## 3. Set the package path

Unless you register a namespace, the path has to be under your address:

```
gno.land/r/<your g1 address>/leaktrace
```

Change it in three places:
- `realm/gnomod.toml` (the `module` line)
- the import line in `realm/z1_leak_flow_filetest.gno`
- the import line in `realm/z2_permissions_filetest.gno`

and set the same path in `GNO_PKGPATH` for the AI service and `VITE_GNO_PKGPATH` for the web app.

Then run the tests again from the folder that holds `gnowork.toml`:

```bash
gno test ./realm -v
```

Mainnet paths are permanent, so settle the name now.

## 4. Deploy to testnet

```bash
gnokey maketx addpkg \
  -pkgdir ./realm \
  -pkgpath gno.land/r/<addr>/leaktrace \
  -gas-fee 1000000ugnot -gas-wanted 50000000 \
  -broadcast -chainid onyx-1 \
  -remote https://rpc.onyx.testnets.gno.land:443 \
  leaktrace
```

If it fails with out of gas, raise `-gas-wanted`. Open `https://onyx.testnets.gno.land/r/<addr>/leaktrace` to see the page.

## 5. Put demo data on it

An empty page scores badly on user appeal. Make a second key (`gnokey add partner`, fund it from the faucet) to play the partner.

```bash
R=https://rpc.onyx.testnets.gno.land:443
P=gno.land/r/<addr>/leaktrace
FLAGS="-gas-fee 1000000ugnot -gas-wanted 10000000 -broadcast -chainid onyx-1 -remote $R"

# a commitment for 3 canary digests (any 64 char hex strings work for the demo)
gnokey query vm/qeval -remote $R -data "$P.ComputeCommitment(\"demo-salt\", \"<d1>,<d2>,<d3>\")"

gnokey maketx call -pkgpath $P -func RegisterDataset -args "Lagos customers Q4" -args <sha256 of a file> -args 1200 $FLAGS leaktrace
gnokey maketx call -pkgpath $P -func IssueLicense -args 0 -args <partner g1 address> -args "Courier Co" -args <commitment> $FLAGS leaktrace
gnokey maketx call -pkgpath $P -func AcknowledgeCopy -args 0 -args <sha256 of the partner copy> $FLAGS partner
gnokey maketx call -pkgpath $P -func FileLeakReport -args 0 -args demo-salt -args "<d1>,<d2>,<d3>" -args 2 -args 91 -args <sha256 of leaked file> -args "https://example.com/leak" -args "Found on a paste site" $FLAGS leaktrace
gnokey maketx call -pkgpath $P -func RespondToReport -args 0 -args "We are checking our export logs." $FLAGS partner
```

Get a sha256 of any file with `sha256sum file.csv`.

## 6. Submit on DoraHacks

1. Push this folder to a public GitHub repo.
2. Record a 2 to 3 minute demo: the problem in one line, the home page, a dataset page, a report page, and one wrong reveal failing.
3. Submit Build on the Gnome Tavern page with the repo, testnet link, video and a short description. Don't start the project name with "Gno".

## 7. Mainnet, before Dec 18, 01:00 UTC (2 AM Lagos)

Same key, chain ID `gnoland-1`, RPC `https://rpc.gno.land:443`. Deploying locks a storage deposit on top of gas. Then add these two lines at the top of the build's Details on DoraHacks:

```
Mainnet deployment link: https://gno.land/r/<addr>/leaktrace
Mainnet realm or package path: gno.land/r/<addr>/leaktrace
```

## 8. Web app and AI service

The AI service holds the vault (salts and canaries). Run it where only the owner can reach it, set `LEAKTRACE_TOKEN`, and back up `ai/data/`. Losing the vault means old licenses can no longer be proven.

On a host whose disk is wiped on restart (Render's free plan), set `DATABASE_URL` to a Postgres connection string, such as one from Neon's free tier. The vault is then stored in one table (`leaktrace_kv`) and survives restarts. On its first start the service fills the database from `LEAKTRACE_SEED` (`ai/seed`, the Onyx demo data). The live demo runs this way: the web app on Netlify (`netlify.toml`) and the AI service on Render (`render.yaml`) with Neon.

```bash
cd ai
GNO_RPC=https://rpc.onyx.testnets.gno.land:443 GNO_CHAIN_ID=onyx-1 \
GNO_PKGPATH=gno.land/r/<addr>/leaktrace LEAKTRACE_TOKEN=<random> npm start
```

For the web app, copy `web/.env.example` to `web/.env`, switch it to the Onyx values, then `npm run build` and host `web/dist` anywhere static. Adena signs every transaction in the browser.
