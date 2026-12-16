import { config } from "./config";

// ---- chain ----

export type ChainDataset = {
  id: number; owner: string; name: string; dataHash: string; rows: number; height: number;
  licenses: number[]; reports: number[];
};
export type ChainLicense = {
  id: number; datasetId: number; partner: string; label: string; commitment: string; status: string;
  issuedHeight: number; copyHash: string; ackHeight: number; ackCount: number;
};
export type ChainReport = {
  id: number; datasetId: number; licenseId: number; reporter: string; evidenceHash: string; source: string;
  matched: number; total: number; confidence: number; verified: boolean; note: string; height: number;
  response: string; respHeight: number;
};
export type ChainState = { datasets: ChainDataset[]; licenses: ChainLicense[]; reports: ChainReport[] };

function b64(s: string) {
  return btoa(String.fromCharCode(...new TextEncoder().encode(s)));
}
function unb64(s: string) {
  return new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
}

async function qevalDirect(expr: string): Promise<string> {
  const res = await fetch(config.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "abci_query", params: { path: "vm/qeval", data: b64(`${config.pkgPath}.${expr}`) } }),
  });
  const body = await res.json();
  const base = body.result?.response?.ResponseBase ?? {};
  if (body.error || base.Error) throw new Error(base.Log || body.error?.message || "query failed");
  const out = unb64(base.Data ?? "").trim();
  const m = out.match(/^\((".*")\s+string\)$/s);
  if (!m) throw new Error("unexpected query result");
  return JSON.parse(m[1]);
}

// Reads the realm straight from the RPC; falls back to the AI service's
// proxy if the browser cannot reach the RPC (CORS, mixed content).
export async function chainState(): Promise<ChainState> {
  try {
    return JSON.parse(await qevalDirect("StateJSON()"));
  } catch {
    return ai<ChainState>("GET", "/api/chain/state");
  }
}

// ---- AI service ----

export type VaultLicense = {
  id: string; datasetId: string; chainLicenseId: number | null; partner: string; label: string;
  commitment: string; copyHash: string; canaryCount: number; canaryAuthor?: "claude" | "rules"; createdAt: string;
  // set once the partner downloaded their copy with a signed request
  delivery?: { ticket: string; nonce: string; ackHeight: number; deliveredAt: string } | null;
};
export type VaultDataset = {
  id: string; chainDatasetId: number | null; name: string; dataHash: string; rows: number; createdAt: string;
  profile: { name: string; kind: string }[];
  licenses: VaultLicense[];
};

export type LicenseMatch = {
  key?: string; licenseId: number; label: string; matched: number; total: number; confidence: number;
  hits: { digest: string; row: number; fields: string[]; strength: number }[];
};
export type Draft = {
  licenseId: number; matched: number; total: number; confidence: number; evidenceHash: string;
  source: string; note: string; facts: string[]; author: string;
};
export type Reveal = { salt: string; digests: string };
export type MatchResult = {
  mapper: string; headerless: boolean; mapping: Record<string, string | null>; rowsScanned: number;
  best: LicenseMatch | null; licenses: LicenseMatch[]; evidenceHash: string; reveal: Reveal | null; draft: Draft | null;
};
export type ScanResult = {
  verdict: "match_found" | "no_match"; checkedAt: string; terms: number;
  sources: { source: string; status: string; detail: string; queries: number }[];
  evidence: { source: string; url: string; title: string; evidenceHash: string; match: LicenseMatch }[];
  inboxHits: { to: string; subject: string; licenseLabel: string; receivedAt: string }[];
  summary: string; reveal: Reveal | null; draft: Draft | null;
};
export type Health = { ok: boolean; ai: string; model: string | null };

// The AI service is reached directly when possible. Some networks cannot
// reach Render's edge, so the site also proxies it at /ai-proxy (see
// netlify.toml). Both are tried; whichever answers /api/health first is used.
// The proxy has a 26 second limit, so long sweeps work best directly.
const PROXY = "/ai-proxy";
let base: string | null = null;
let probing: Promise<string> | null = null;

function probe(): Promise<string> {
  const candidates = [config.ai];
  if (!/^(localhost|127\.0\.0\.1)$/.test(window.location.hostname)) candidates.push(PROXY);
  return new Promise((resolve, reject) => {
    let failed = 0;
    for (const b of candidates) {
      fetch(b + "/api/health", { signal: AbortSignal.timeout(90_000) })
        .then((r) => (r.ok ? resolve(b) : Promise.reject()))
        .catch(() => ++failed === candidates.length && reject(new Error("AI service is not answering")));
    }
  });
}

async function aiBase(): Promise<string> {
  if (base) return base;
  probing ??= probe().then(
    (b) => ((base = b), (probing = null), b),
    (e) => ((probing = null), Promise.reject(e)),
  );
  return probing;
}

export async function ai<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.aiToken) headers.authorization = `Bearer ${config.aiToken}`;
  const b = await aiBase();
  let res: Response;
  try {
    res = await fetch(b + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch (e) {
    base = null; // network failure: probe again next time
    throw e;
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (b === PROXY && res.status === 504) throw new Error("The AI service took too long through the proxy. Try again in a moment.");
    throw new Error(json.error || `AI service error ${res.status}`);
  }
  return json as T;
}

// The partner's copy is released only after the partner wallet signs a
// one-time request on-chain (see copyTicket). The nonce never leaves this
// browser except to the AI service, and only after that signature.
export function newNonce(): string {
  const b = crypto.getRandomValues(new Uint8Array(32));
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

// Same as copyTicket in ai/src/hash.ts.
export async function copyTicket(copyHash: string, nonce: string): Promise<string> {
  return sha256File(new Blob([`leaktrace-copy-v1:${copyHash.toLowerCase()}:${nonce.toLowerCase()}`]));
}

export async function fetchCopy(licenseId: string, nonce: string): Promise<Blob> {
  const b = await aiBase();
  const headers: Record<string, string> = {};
  if (config.aiToken) headers.authorization = `Bearer ${config.aiToken}`;
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`${b}/api/licenses/${licenseId}/copy.csv?nonce=${nonce}`, { headers });
    if (res.ok) return res.blob();
    const json = await res.json().catch(() => ({}));
    // 425: the signed request is in a block but the RPC hasn't caught up
    if (res.status === 425 && attempt < 6) {
      await new Promise((r) => setTimeout(r, 2500));
      continue;
    }
    throw new Error(json.error || `AI service error ${res.status}`);
  }
}

export async function sha256File(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
