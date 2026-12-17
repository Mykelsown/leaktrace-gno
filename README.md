# LeakTrace

[![CI](https://github.com/Mykelsown/leaktrace-gno/actions/workflows/ci.yml/badge.svg)](https://github.com/Mykelsown/leaktrace-gno/actions/workflows/ci.yml)

Share data with partners. If it leaks, prove who leaked it.

Companies send the same customer file to delivery firms, credit bureaus and AI vendors. When that file shows up for sale online, every partner says "not us", and there is no way to prove otherwise. I built LeakTrace to settle that question with evidence nobody can delete.

**Demo video (2 min):** [youtu.be/2wb78qkT15k](https://youtu.be/2wb78qkT15k). It shows the full flow on Gno.land mainnet: register a dataset, license partners, the partner signs for its copy, the leaked copy is traced back to Ridge Advisory, and the report is filed on-chain.

## Why this matters

- **Partner leaks are now about half of all breaches.** 48% of breaches in Verizon's 2026 report involved a third party, up from 30% a year earlier and 15% the year before ([Verizon](https://www.verizon.com/about/news/breach-industry-wide-dbir-finds)).
- **They hit most of the people affected.** In Kroll's cases from June 2025 to June 2026, 69% of affected people were exposed through a third party ([Kroll](https://www.kroll.com/en/newsroom/7-out-of-10-individuals-hit-by-data-breaches-via-third-party)).
- **They are costly and slow to find.** A breach costs $4.44M on average ($10.22M in the US) and takes 241 days to find and contain ([IBM](https://newsroom.ibm.com/2025-07-30-ibm-report-13-of-organizations-reported-breaches-of-ai-models-or-applications,-97-of-which-reported-lacking-proper-ai-access-controls)).
- **The owner pays for the partner's leak.** Poland fined McDonald's Polska €4M over a leak at its processor, partly for not supervising that processor ([EDPB](https://www.edpb.europa.eu/news/national-news/2025/polish-sa-administrative-fine-eur-4-022-773-mcdonalds-polska-sp-z-oo-and_it)).
- **The tracing method works, but the evidence is private.** In April 2026, Elections Alberta traced a leaked voter list to one party's copy using fake names planted in each copy ([Elections Alberta](https://www.elections.ab.ca/?p=16834), [Global News](https://globalnews.ca/news/11823997/alberta-elector-list-breach/)). The record of who got which copy sat in the agency's own files. LeakTrace puts that record, and the finding, on-chain where neither side can edit it.

Sources, methods and caveats: [docs/the-problem.md](docs/the-problem.md).

## Evaluate it in 2 minutes

No wallet needed for this part.

1. Open [leaktrace-1.netlify.app/app](https://leaktrace-1.netlify.app/app).
2. Download [`sample-data/demo-leak.csv`](sample-data/demo-leak.csv). It is a leaked copy of the demo dataset with the columns renamed, no header row, phones reformatted and rows dropped.
3. Drop it on **Leak check**. It comes back traced to Courier Co, 4 of 5 canaries found, 99% confidence, with the column mapping it used.
4. Open [Report 0 on gnoweb](https://gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:report/0) on Gno.land mainnet. That is the same trace, filed on-chain, checked by the realm, and permanent.

| Landing page | Leak check on `demo-leak.csv`, filed on mainnet |
|---|---|
| ![Landing page](docs/screenshots/landing.png) | ![Case report: traced to Courier Co, 4 of 5 canaries, 99%, filed on-chain](docs/screenshots/trace-mainnet.png) |

![The LeakTrace realm on Gno.land mainnet: 2 datasets, 3 licenses, 1 leak report](docs/screenshots/mainnet-realm.png)

To see the rest, connect Adena on Gno.land mainnet: register a dataset, issue licenses, and run **Confirm data leak from internet**, which searches the web and GitHub using only canary values. Then switch to the partner's wallet and press **Get my copy** in the Partner tab: only that wallet can download its copy, by signing for it on-chain.

## Live on Gno.land mainnet

- Live app: [leaktrace-1.netlify.app](https://leaktrace-1.netlify.app/), on mainnet (`gnoland-1`). Connect Adena on Gno.land mainnet. The AI service runs on Render on Claude (`claude-opus-5-5`), with its vault in Postgres. `/api/health` on the service reports the live AI mode and chain.
- Realm: [`gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace`](https://gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace)
- Demo dataset: [Lagos loan applicants Q4](https://gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:dataset/0), with licenses to Courier Co and Swift Logistics
- Leak report: [Report 0](https://gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:report/0), `demo-leak.csv` traced to Courier Co, 4 of 5 canaries, 99%, checked by the realm
- Claude-written canaries: [Chef test: Nigerian soups](https://gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:dataset/1), a recipe table with no ids, emails or phones, fingerprinted by invented dish names
- Deployed with `scripts/mainnet-deploy.sh`.

How to tell the two deployments apart: the realm path is the same on both chains, because it comes from the deployer's address. The host is what differs: `gno.land/r/...` is mainnet, `onyx.testnets.gno.land/r/...` is the Onyx testnet.

The vault keeps each record's on-chain id per chain, so the same service can serve either network (set `GNO_CHAIN_ID` and `GNO_RPC` on the AI service, and `VITE_GNO_CHAIN_ID`, `VITE_GNO_RPC` and `VITE_GNOWEB_URL` on the web app).

## Testnet demo (Onyx)

The full flow was first run on the Onyx testnet, and those records stay public:

- Realm: [`gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace`](https://onyx.testnets.gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace)
- Demo dataset: [Lagos loan applicants Q4](https://onyx.testnets.gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:dataset/0)
- Demo leak report: [Report 0](https://onyx.testnets.gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:report/0), traced to Courier Co, 4 of 5 canaries, checked on-chain
- Partner flow with a real second wallet: [Report 1](https://onyx.testnets.gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace:report/1), traced to Swift Logistics (license 2). The partner signed for its copy on-chain and posted a reply to the report.

`sample-data/demo-leak.csv` is the leaked copy behind Report 0: renamed columns, no header, reformatted phones, rows dropped. `scripts/onyx-deploy.sh` deploys the realm and creates this demo data.

`scripts/onyx-partner-demo.sh` runs the partner side with a second key:

1. Create the partner key in your own terminal and write the mnemonic down offline: `gnokey add partner`
2. Start the AI service against Onyx (see DEPLOY.md section 8).
3. Run `./scripts/onyx-partner-demo.sh`. It asks for both key passwords, funds the partner with 50 GNOT from the owner if needed, issues the license, has the partner sign for its copy, leaks and traces the copy, files the report, and posts the partner's reply.

`sample-data/partner-copy.csv` and `sample-data/partner-leak.csv` are the partner's copy and the leaked file behind Report 1.

## How it works

1. **Register a dataset.** The owner records the sha256 hash of the clean master file on-chain.
2. **Issue a license per partner.** Each partner gets their own copy with a few realistic fake records hidden inside (canaries). The realm stores only a commitment: `sha256(salt + ":" + canary digests)`. The canaries stay secret, so a leaker cannot find and strip them.
3. **Only the partner gets their copy, and signs for it.** The owner's side of the app has no download button. The partner connects their own wallet, opens the Partner tab and presses **Get my copy**:
   1. The browser makes a random one-time nonce.
   2. The partner signs `AcknowledgeCopy` in Adena with `sha256("leaktrace-copy-v1:" + copyHash + ":" + nonce)`. The realm lets only the license's partner call it.
   3. The browser sends the nonce to the AI service, which releases the file only if that exact value is on-chain for an active license, and only once per nonce.
   4. The browser checks the file against `copyHash` before saving it.

   One signature does two jobs: it proves this wallet asked for the copy, and it is the partner's public receipt for that exact file. After delivery the service publishes the nonce, so anyone can recompute the value and check it against the chain. Every download is a new signature, so it costs the partner a small transaction fee.
4. **Trace a leak.** When a leaked file turns up, the matcher finds the canaries in it. The owner files a leak report and reveals the salt and digests. The realm recomputes the commitment and only accepts the report if it matches that partner's license. Reports can never be edited or deleted.
5. **Right of reply.** The accused partner can post one public response to each report.

Everything is browsable on gnoweb: the home page, each dataset, and each leak report.

## Realm API

| Function | Who | What it does |
|---|---|---|
| `RegisterDataset(name, dataHash, rows)` | anyone | Creates a dataset owned by the caller |
| `IssueLicense(datasetID, partner, label, commitment)` | dataset owner | Licenses one fingerprinted copy to a partner address |
| `AcknowledgeCopy(licenseID, copyHash)` | licensed partner | Signed receipt for the copy. The web app signs a one-time request bound to the copy's hash, which also unlocks the download |
| `RevokeLicense(licenseID)` | dataset owner | Ends a license, history stays |
| `FileLeakReport(licenseID, salt, digests, matched, confidence, evidenceHash, source, note)` | dataset owner | Verifies revealed canaries against the license and files a permanent report |
| `RespondToReport(reportID, response)` | accused partner | One public response |
| `ComputeCommitment(salt, digests)` | read only | Same commitment format the owner's tooling uses |
| `GetDataset`, `GetLicense`, `GetReport`, `LicensesOf`, counts | read only | One-line summaries for `qeval` |
| `StateJSON`, `DatasetJSON`, `LicenseJSON`, `ReportJSON` | read only | JSON for the web app and the AI service |

`digests` is a comma separated list of sha256 hex strings, one per canary record, in a fixed order.

## Why a commitment and not the canaries

If the canaries were public, a leaker could delete those rows before selling the file. Storing only a salted hash keeps them secret until the owner needs to prove a leak, and the reveal is checked by the chain itself, not by me.

## Security model

In short: the chain guarantees that a report can only point at the partner who really received those canaries, and that nobody can change it later. It does not see the leaked file itself.

What the realm enforces by itself, with no trust in my service:

- Only a dataset's owner can issue or revoke its licenses and file leak reports against them.
- A report is accepted only if `sha256(salt + ":" + digests)` equals the commitment stored when the license was issued. The owner cannot invent canaries after the fact or pin a leak on a partner who never had them.
- Only the licensed partner can sign for a copy (and so unlock its download), and only the accused partner can reply to a report, once.
- Reports cannot be edited or deleted.

What depends on the owner's off-chain tooling (the AI service):

- Making the canaries and the partner copies, and keeping the salts secret until a report is filed.
- One license per wallet per dataset. The AI service and the web app refuse a second license to a wallet that already holds an active one for that dataset (revoke it first). The deployed realm does not check this, so someone calling `IssueLicense` directly could still do it.
- Keeping each partner's copy away from the owner. The web app and the API only release a copy to the partner wallet, but the owner runs the AI service and its vault, so an owner determined to frame a partner could still read the vault directly. What protects the partner is on-chain: the commitment to the canaries was fixed when the license was issued, and the partner's signature binds their receipt to one copy hash.
- Matching a leaked file. The realm checks that the revealed canaries belong to that license; it does not see the leaked file, so the evidence hash and the matched count are the owner's claim, and the partner's signed receipt and right of reply are the counterweight.

Limits worth knowing:

- Canaries prove which copy leaked, not who inside that partner leaked it, or that the partner was not itself breached. The report says "traced to", not "guilty".
- A leaker who gets two partners' copies can diff them and strip the rows that differ. Collusion between partners is out of scope.
- Filing a report reveals that license's salt and canaries on-chain. After that the license is burned: reissue a fresh copy if the partnership continues.

### Why the demo salts are in this repo

`ai/seed/` holds the demo vault: the salts, canaries and partner copies for the two demo licenses. They are public on purpose. Both licenses already have leak reports on Onyx, and filing a report reveals the salt and digests on-chain anyway, so nothing in the seed is secret any more. The seed lets anyone run the demo locally and seeds the hosted service's database on first start.

It is also why the live internet sweep finds leaks on GitHub: the copies in this repo really are public copies of the fingerprinted files, so the sweep traces them, correctly, to Courier Co and Swift Logistics.

A real owner's vault lives only in their own database (`DATABASE_URL`) and is never committed. `ai/data/` is gitignored for that reason.

## What data it fits

Any table where rows have something of their own: customer lists, loan applicants, transactions and leads (fingerprinted by id, email and phone), but also product catalogues, listings or recipe tables, where Claude picks a column such as the product or dish name and invents new entries in the same style. A canary's fingerprint survives renamed columns, reformatting and shuffling.

It is not a fit for tables where no column is unique to a row (only categories, numbers and dates), or for free text such as documents and source code, which needs watermarking instead.

## Layout

| Path | What it is |
|---|---|
| `realm/` | The Gno realm: licenses, commitments, leak reports, gnoweb pages |
| `ai/` | AI service (Node + TypeScript): owner's vault, canary generator, leak matcher, internet scan, report drafts |
| `web/` | Web app (React + Vite, Adena wallet): data owner, partner and trace-a-leak screens |
| `scripts/e2e-local.sh` | The whole flow on a local gnodev chain with gnokey + the AI service |
| `sample-data/` | Demo CSVs (customers, loan applicants, card transactions) |

## The AI layer

The live service runs on Claude (`LEAKTRACE_AI=claude`). Each Claude step also has a rule-based version, used when no API key is set (local development and tests) and as a fallback if a Claude call fails; results always say which one produced them (`mapper: "claude"` or `"heuristic (fallback)"`, `author: "claude"` or `"template"`).

- **Canary writer** (`designCanariesWithClaude` and `writeCanaryRowsWithClaude` in `ai/src/llm.ts`, checks in `ai/src/canary.ts`). When a dataset is filed, Claude reads its columns and writes a style note for each one (language, region, naming habits, formats), and picks the fingerprint columns. For each license it then writes fake rows in that style, so canaries blend in whether the file is loan applicants, a product catalogue or a chef's recipe table. Every row is checked in code before it is planted: right formats, numbers in range, and fingerprint values that match no real row, no other canary and no earlier license. Rows that fail are dropped. The built-in generator (`generateCanaries`) takes over if Claude is unreachable, for datasets with ids, emails or phones. Set `CANARY_EMAIL_DOMAIN` to a domain you own so mail to a canary is a signal too.
- **Leak matcher** (`ai/src/matcher.ts`). Maps the leaked file's columns back to the schema (by value types and header names, or by Claude), detects a missing header, normalises emails, phones and names, finds each partner's canaries and scores the match. Confidence is `1 - 0.3^evidence`, where an email hit counts 1, a phone 0.9, an id 0.8, a name 0.5, so 1 strong canary gives 70%, 2 give 91%, 3 give 97%. If several partners' canaries show up, everyone's confidence drops so the owner looks closer.
- **Confirm data leak from internet** (`ai/src/search.ts`). Uses only canary values as search terms, so real customer data never reaches a search service. Sources: web search (Claude's web search tool), GitHub code search (`GITHUB_TOKEN`), a paste feed folder (`data/paste-feed/`, a local mirror for the demo) and the canary inbox (`POST /api/inbox` webhook). The paste feed is for local demos only; production sets `LEAKTRACE_PASTE_FEED=off`, so a live sweep reports only real sources. Every candidate page is downloaded and run through the matcher here, so the verdict never rests on the model's word. The answer is "match found" with evidence, or "no match in the sources checked", never "not leaked".
- **Investigator** (`ai/src/investigator.ts`). Reads the realm (license, the partner's signed receipt, earlier reports) and drafts the report note. The owner edits it and signs with Adena; nothing is filed automatically.

What Claude sees: the original schema's column names and types; for canary writing, the shape of each column's values with letters and digits masked ("Egusi soup" becomes "Aaaaa aaaa"), number and date ranges, and the values of category columns (such as a list of states); the header and first rows of the leaked file (already public); canary search terms; and hit metadata. Never the master file or the salts. An owner who wants closer style matching can opt in to sending a few real example rows with `CANARY_STYLE_ROWS=3`.

## Run it locally

Needs Go (for the gno tools), Node 20+ and the Adena browser extension.

```bash
# 1. gno tools
git clone https://github.com/gnolang/gno.git && (cd gno && make install)

# 2. tests
gno test ./realm -v
(cd ai && npm install && npm test)

# 3. local chain with the realm (gnoweb on :8888, RPC on :26657)
gnodev local -no-watch ./realm

# 4. AI service on :8787
cd ai && GNO_RPC=http://127.0.0.1:26657 npm start
#   LEAKTRACE_AI=claude to use Claude (ant auth login, or set ANTHROPIC_API_KEY)

# 5. web app on :5173
cd web && cp .env.example .env && npm install && npm run dev
```

In Adena, add a custom network with chain ID `dev` and RPC `http://127.0.0.1:26657`, and import gnodev's test1 key (its mnemonic is printed when gnodev starts) as the owner. Make a second account for the partner and fund it (`gnodev local -add-account <g1 address>=10000000000ugnot ./realm`).

`scripts/e2e-local.sh` runs the whole flow from the command line: register, two licenses, the owner refused the partner's copy (HTTP 403), the partner's signed request and download, a leaked copy with renamed columns, reformatted phones, no header and dropped rows, the trace, a wrong reveal that the realm rejects, the real report, the partner's reply, and an internet scan that finds the paste.

## Tests

- `gno test ./realm -v`: unit tests for the commitment format, input checks, JSON output and every `Render` page; two filetests run the whole flow as separate users and every permission check.
- `cd ai && npm test`: commitment parity with the realm, canaries per partner, the matcher against renamed columns, reformatted values, sampling and a missing header, and the HTTP API end to end.

## Built with

Gno on Gno.land, gnokey and gnodev. Built for the Gnome Tavern hackathon.
