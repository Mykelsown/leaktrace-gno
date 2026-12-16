// LeakTrace AI service: the data owner's private back office.
// It keeps the vault (master files, canaries, salts), builds partner copies,
// runs the matcher and the internet scan, and drafts reports. All signing
// happens in the owner's Adena wallet in the browser, never here.

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { join } from "node:path";
import { parseCsv, toCsv, type Table } from "./csv.js";
import { sha256Hex, newSalt, computeCommitment, copyTicket } from "./hash.js";
import { profileTable, generateCanaries, buildPartnerCopy, acceptCanaryRows, type Canary } from "./canary.js";
import { matchLeak, heuristicMapper, type ColumnMapper } from "./matcher.js";
import { aiMode, claudeMapper, MODEL, designCanariesWithClaude, writeCanaryRowsWithClaude } from "./llm.js";
import { chainConfig, fetchState, type ChainState } from "./gno.js";
import { Vault, type VaultDataset, type VaultLicense } from "./vault.js";
import { scanInternet, githubSource, pasteFeedSource, webSource } from "./search.js";
import { draftReport } from "./investigator.js";

const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.LEAKTRACE_TOKEN || "";
const CANARY_DOMAIN = process.env.CANARY_EMAIL_DOMAIN || "";
const MAX_BODY = 20 * 1024 * 1024;

// opts.chainState replaces the chain read, for tests.
export function createApp(vault = new Vault(), opts: { chainState?: () => Promise<ChainState> } = {}) {
  const mapper = (): ColumnMapper => (aiMode() === "claude" ? claudeMapper : heuristicMapper);
  const cfg = chainConfig();
  const readState = opts.chainState ?? (() => fetchState(cfg));

  // One license per wallet per dataset. The live realm doesn't enforce this,
  // so the service refuses to make a second copy while the wallet holds an
  // active license (on-chain, or prepared here and not yet on-chain).
  // Revoking the old license frees the wallet for a new one.
  async function assertNoLicense(d: VaultDataset, partner: string) {
    const state = await stateOrNull();
    const onChain = d.chainDatasetId === null ? undefined
      : state?.licenses.find((x) => x.datasetId === d.chainDatasetId && x.partner === partner && x.status === "active");
    if (onChain) {
      throw httpError(409, `this wallet already holds license ${onChain.id} ("${onChain.label}") for this dataset; revoke it first to issue a new one`);
    }
    const mine = vault.licenses(d.id).filter((l) => l.partner === partner);
    const pending = mine.find((l) => l.chainLicenseId === null);
    if (pending) {
      throw httpError(409, `a license for this wallet ("${pending.label}") is prepared but not on-chain yet; put that one on-chain instead`);
    }
    if (mine.length && !state) throw httpError(503, "could not read the chain to check this wallet's licenses; try again");
  }

  async function stateOrNull(): Promise<ChainState | null> {
    try {
      return await readState();
    } catch {
      return null;
    }
  }

  // Claude writes the canaries in the dataset's own style; every row is
  // checked before use. The built-in generator covers outages and datasets
  // filed without Claude.
  async function makeCanaries(d: VaultDataset, master: Table, count: number, salt: string, avoid: Set<string>) {
    if (aiMode() === "claude") {
      try {
        const rows = await writeCanaryRowsWithClaude(d.name, master, d.profile, count * 2);
        const { canaries, rejected } = acceptCanaryRows(master, d.profile, rows, { count, canaryDomain: CANARY_DOMAIN, avoid });
        if (rejected) console.warn(`canaries: dropped ${rejected} of Claude's rows that failed the checks`);
        if (canaries.length >= count) return { canaries, author: "claude" as const };
        console.warn(`canaries: only ${canaries.length} of ${count} rows from Claude passed the checks; using the built-in generator`);
        for (const c of canaries) avoid.delete(c.digest);
      } catch (err) {
        console.warn("canary writing with Claude failed, using the built-in generator:", (err as Error).message);
      }
    }
    try {
      const canaries: Canary[] = generateCanaries(master, { count, seed: salt, canaryDomain: CANARY_DOMAIN, avoid, profile: d.profile });
      return { canaries, author: "rules" as const };
    } catch (err) {
      throw httpError(503, (err as Error).message);
    }
  }

  const publicDataset = (d: VaultDataset) => ({
    ...d,
    licenses: vault.licenses(d.id).map(publicLicense),
  });
  const publicLicense = (l: VaultLicense) => ({
    id: l.id,
    datasetId: l.datasetId,
    chainLicenseId: l.chainLicenseId,
    partner: l.partner,
    label: l.label,
    commitment: l.commitment,
    copyHash: l.copyHash,
    canaryCount: l.canaries.length,
    canaryAuthor: l.canaryAuthor ?? "rules",
    // public once used: anyone can recompute the ticket the partner signed
    delivery: l.delivery ?? null,
    createdAt: l.createdAt,
  });

  type Handler = (req: IncomingMessage, params: string[], body: any) => Promise<unknown>;
  const routes: [string, RegExp, Handler][] = [
    ["GET", /^\/api\/health$/, async () => ({ ok: true, vault: vault.storage, ai: aiMode(), model: aiMode() === "claude" ? MODEL : null, chain: cfg })],

    ["GET", /^\/api\/chain\/state$/, async () => readState()],

    ["GET", /^\/api\/datasets$/, async () => vault.datasets().map(publicDataset)],

    // Upload a master file. Returns the hash to register on-chain.
    ["POST", /^\/api\/datasets$/, async (_r, _p, body) => {
      const name = String(body.name ?? "").trim();
      const csv = String(body.csv ?? "");
      if (!name || name.length > 80) throw httpError(400, "name must be 1 to 80 characters");
      const t = parseCsv(csv);
      if (t.header.length < 2 || t.rows.length < 1) throw httpError(400, "csv needs a header and at least one row");
      const id = vault.newId();
      let profile = profileTable(t, CANARY_DOMAIN);
      let canaryDesign: "claude" | "rules" = "rules";
      if (aiMode() === "claude") {
        try {
          profile = await designCanariesWithClaude(name, t, profile);
          canaryDesign = "claude";
        } catch (err) {
          console.warn("canary design with Claude failed, using the built-in profile:", (err as Error).message);
        }
      }
      const d: VaultDataset = {
        id,
        chainDatasetId: null,
        name,
        dataHash: sha256Hex(csv),
        rows: t.rows.length,
        file: vault.writeFile(`${id}-master.csv`, csv),
        profile,
        canaryDesign,
        createdAt: new Date().toISOString(),
      };
      vault.addDataset(d);
      return publicDataset(d);
    }],

    // After RegisterDataset is confirmed, remember the on-chain id.
    ["POST", /^\/api\/datasets\/([\w-]+)\/link$/, async (_r, [id], body) => {
      const chainId = Number(body.chainDatasetId);
      if (!Number.isInteger(chainId) || chainId < 0) throw httpError(400, "chainDatasetId must be a whole number");
      const state = await stateOrNull();
      const d = vault.dataset(id);
      if (!d) throw httpError(404, "dataset not found");
      const onChain = state?.datasets.find((x) => x.id === chainId);
      if (state && (!onChain || onChain.dataHash !== d.dataHash)) {
        throw httpError(409, "that on-chain dataset does not have this file's hash");
      }
      return publicDataset(vault.updateDataset(id, { chainDatasetId: chainId }));
    }],

    // Make a partner's canaries and copy. Returns the commitment to sign.
    ["POST", /^\/api\/datasets\/([\w-]+)\/licenses$/, async (_r, [id], body) => {
      const d = vault.dataset(id);
      if (!d) throw httpError(404, "dataset not found");
      const partner = String(body.partner ?? "").trim();
      const label = String(body.label ?? "").trim();
      const count = Math.min(16, Math.max(2, Number(body.canaries ?? 5) || 5));
      if (!/^g1[0-9a-z]{38}$/.test(partner)) throw httpError(400, "partner must be a g1... address");
      if (!label || label.length > 80) throw httpError(400, "label must be 1 to 80 characters");
      await assertNoLicense(d, partner);

      const master = parseCsv(vault.readFile(d.file));
      const salt = newSalt();
      const avoid = new Set(vault.licenses().flatMap((l) => l.digests));
      const { canaries, author } = await makeCanaries(d, master, count, salt, avoid);
      const digests = canaries.map((c) => c.digest);
      const copy = toCsv(buildPartnerCopy(master, canaries, salt));
      const lid = vault.newId();
      const l: VaultLicense = {
        id: lid,
        datasetId: d.id,
        chainLicenseId: null,
        partner,
        label,
        salt,
        canaries,
        canaryAuthor: author,
        digests,
        commitment: computeCommitment(salt, digests),
        copyHash: sha256Hex(copy),
        copyFile: vault.writeFile(`${d.id}-${lid}-copy.csv`, copy),
        createdAt: new Date().toISOString(),
      };
      vault.addLicense(l);
      return publicLicense(l);
    }],

    ["POST", /^\/api\/licenses\/([\w-]+)\/link$/, async (_r, [id], body) => {
      const chainId = Number(body.chainLicenseId);
      if (!Number.isInteger(chainId) || chainId < 0) throw httpError(400, "chainLicenseId must be a whole number");
      const l = vault.license(id);
      if (!l) throw httpError(404, "license not found");
      const state = await stateOrNull();
      const onChain = state?.licenses.find((x) => x.id === chainId);
      if (state && (!onChain || onChain.commitment !== l.commitment)) {
        throw httpError(409, "that on-chain license does not carry this commitment");
      }
      return publicLicense(vault.updateLicense(id, { chainLicenseId: chainId }));
    }],

    // Trace an uploaded leaked file.
    ["POST", /^\/api\/datasets\/([\w-]+)\/match$/, async (_r, [id], body) => {
      const d = vault.dataset(id);
      if (!d) throw httpError(404, "dataset not found");
      const csv = String(body.csv ?? "");
      if (!csv.trim()) throw httpError(400, "csv is empty");
      const licenses = vault.licenses(d.id);
      const result = await matchLeak(
        parseCsv(csv),
        d.profile,
        licenses.map((l) => ({ key: l.id, licenseId: l.chainLicenseId ?? -1, label: l.label, canaries: l.canaries })),
        mapper(),
      );
      // the browser hashes the file's raw bytes; prefer that over the decoded text
      const evidenceHash = /^[0-9a-f]{64}$/i.test(String(body.evidenceHash ?? ""))
        ? String(body.evidenceHash).toLowerCase()
        : sha256Hex(csv);
      let draft = null;
      let reveal = null;
      if (result.best) {
        const lic = vault.license(result.best.key!)!;
        reveal = { salt: lic.salt, digests: lic.digests.join(",") };
        draft = await draftReport({
          state: await stateOrNull(),
          match: result.best,
          evidenceHash,
          source: String(body.source ?? ""),
          rowsScanned: result.rowsScanned,
          datasetName: d.name,
        });
      }
      return { ...result, evidenceHash, reveal, draft };
    }],

    // "Confirm data leak from internet"
    ["POST", /^\/api\/datasets\/([\w-]+)\/scan$/, async (_r, [id]) => {
      const d = vault.dataset(id);
      if (!d) throw httpError(404, "dataset not found");
      // The paste feed is a local folder of demo pastes. Production sets
      // LEAKTRACE_PASTE_FEED=off so the sweep only reports real sources.
      const sources = [webSource, githubSource];
      if (process.env.LEAKTRACE_PASTE_FEED !== "off") sources.push(pasteFeedSource(join(vault.dir, "paste-feed")));
      const result = await scanInternet(vault, d, sources, mapper());
      const top = result.evidence[0];
      let draft = null;
      let reveal = null;
      if (top && top.match.confidence >= 70 && top.match.key) {
        const lic = vault.license(top.match.key)!;
        reveal = { salt: lic.salt, digests: lic.digests.join(",") };
        draft = await draftReport({
          state: await stateOrNull(),
          match: top.match,
          evidenceHash: top.evidenceHash,
          source: top.url,
          rowsScanned: 0,
          datasetName: d.name,
        });
      }
      return { ...result, reveal, draft };
    }],

    // Webhook for mail arriving at canary addresses (point your mail
    // provider's inbound webhook here).
    ["POST", /^\/api\/inbox$/, async (_r, _p, body) => {
      const m = { to: String(body.to ?? ""), from: String(body.from ?? ""), subject: String(body.subject ?? "").slice(0, 200), receivedAt: new Date().toISOString() };
      if (!m.to.includes("@")) throw httpError(400, "to must be an email address");
      vault.addInbox(m);
      return { ok: true };
    }],
  ];

  return async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("access-control-allow-origin", process.env.CORS_ORIGIN || "*");
    res.setHeader("access-control-allow-headers", "content-type, authorization");
    if (req.method === "OPTIONS") return void res.writeHead(204).end();

    const url = new URL(req.url ?? "/", "http://x");
    try {
      if (TOKEN && url.pathname !== "/api/health" && req.headers.authorization !== `Bearer ${TOKEN}`) {
        throw httpError(401, "missing or wrong token");
      }
      // The partner's copy. Only the licensed partner can get it: their
      // browser makes a one-time nonce, signs copyTicket(copyHash, nonce)
      // on-chain with AcknowledgeCopy (the realm lets only the license's
      // partner call that), then sends the nonce here. The owner's side of
      // the web app never offers this file.
      const copy = url.pathname.match(/^\/api\/licenses\/([\w-]+)\/copy\.csv$/);
      if (req.method === "GET" && copy) {
        const l = vault.license(copy[1]);
        if (!l) throw httpError(404, "license not found");
        const nonce = (url.searchParams.get("nonce") ?? "").toLowerCase();
        if (!/^[0-9a-f]{64}$/.test(nonce)) {
          throw httpError(403, "only the licensed partner can download this copy, after signing a request from the partner wallet");
        }
        if (l.chainLicenseId === null) throw httpError(409, "this license is not on-chain yet");
        if (l.delivery?.nonce === nonce) throw httpError(409, "this request was already used; sign a new one");
        const state = await stateOrNull();
        if (!state) throw httpError(503, "could not read the chain to check the request; try again");
        const onChain = state.licenses.find((x) => x.id === l.chainLicenseId);
        if (!onChain || onChain.partner !== l.partner) throw httpError(409, "the on-chain license does not match this one");
        if (onChain.status !== "active") throw httpError(403, "this license is revoked");
        const ticket = copyTicket(l.copyHash, nonce);
        // 425: the partner's transaction may not be readable on the RPC yet
        if (onChain.copyHash !== ticket) throw httpError(425, "no signed request for this copy on-chain yet");
        vault.updateLicense(l.id, { delivery: { ticket, nonce, ackHeight: onChain.ackHeight, deliveredAt: new Date().toISOString() } });
        await vault.flush();
        res.writeHead(200, {
          "content-type": "text/csv",
          "content-disposition": `attachment; filename="${l.label.replace(/[^\w-]+/g, "_")}-copy.csv"`,
        });
        return void res.end(vault.readFile(l.copyFile));
      }
      for (const [method, re, h] of routes) {
        const m = url.pathname.match(re);
        if (!m || req.method !== method) continue;
        const body = method === "POST" ? await readJson(req) : {};
        const out = await h(req, m.slice(1), body);
        await vault.flush();
        res.writeHead(200, { "content-type": "application/json" });
        return void res.end(JSON.stringify(out));
      }
      throw httpError(404, "not found");
    } catch (err) {
      const e = err as Error & { status?: number };
      const status = e.status ?? 500;
      if (status >= 500) console.error(e);
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: e.message }));
    }
  };
}

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

async function readJson(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    size += (c as Buffer).length;
    if (size > MAX_BODY) throw httpError(413, "file too large (20 MB max)");
    chunks.push(c as Buffer);
  }
  if (!size) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw httpError(400, "body must be JSON");
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const vault = await Vault.open();
  createServer(createApp(vault)).listen(PORT, () => {
    const c = chainConfig();
    console.log(`LeakTrace AI service on http://localhost:${PORT}  (vault: ${vault.storage}, ai: ${aiMode()}, chain: ${c.chainId} ${c.rpc}, realm: ${c.pkgPath})`);
  });
}
