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

export async function ai<T>(method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (config.aiToken) headers.authorization = `Bearer ${config.aiToken}`;
  const res = await fetch(config.ai + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json.error || `AI service error ${res.status}`);
  return json as T;
}

export function copyUrl(licenseId: string) {
  return `${config.ai}/api/licenses/${licenseId}/copy.csv`;
}

export async function sha256File(file: Blob): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
