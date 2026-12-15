// Read-only access to the realm over the Gno RPC (abci_query vm/qeval and
// vm/qrender). The same queries gnomcp exposes as tools.

export type ChainConfig = { rpc: string; pkgPath: string; chainId: string };

export function chainConfig(): ChainConfig {
  return {
    rpc: (process.env.GNO_RPC || "http://127.0.0.1:26657").replace(/\/$/, ""),
    pkgPath: process.env.GNO_PKGPATH || "gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace",
    chainId: process.env.GNO_CHAIN_ID || "dev",
  };
}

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

async function abciQuery(cfg: ChainConfig, path: string, data: string): Promise<string> {
  const res = await fetch(cfg.rpc, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "abci_query",
      params: { path, data: Buffer.from(data).toString("base64") },
    }),
  });
  if (!res.ok) throw new Error(`gno rpc ${res.status}`);
  const body = (await res.json()) as any;
  if (body.error) throw new Error(`gno rpc: ${body.error.message ?? JSON.stringify(body.error)} ${body.error.data ?? ""}`);
  const base = body.result?.response?.ResponseBase ?? body.result?.response ?? {};
  if (base.Error) {
    const log = base.Log || JSON.stringify(base.Error);
    throw new Error(`gno query failed: ${log}`);
  }
  return Buffer.from(base.Data ?? "", "base64").toString("utf8");
}

// Turns qeval output like `("text" string)` or `(3 int)` into a JS value.
export function parseQevalResult(out: string): string | number | boolean {
  const s = out.trim();
  const str = s.match(/^\((".*")\s+string\)$/s);
  if (str) return JSON.parse(str[1]) as string;
  const num = s.match(/^\((-?\d+)\s+u?int\d*\)$/);
  if (num) return Number(num[1]);
  const bool = s.match(/^\((true|false)\s+bool\)$/);
  if (bool) return bool[1] === "true";
  throw new Error(`unexpected qeval result: ${s.slice(0, 200)}`);
}

export async function qeval(cfg: ChainConfig, expr: string) {
  return parseQevalResult(await abciQuery(cfg, "vm/qeval", `${cfg.pkgPath}.${expr}`));
}

export async function qrender(cfg: ChainConfig, path: string): Promise<string> {
  return abciQuery(cfg, "vm/qrender", `${cfg.pkgPath}:${path}`);
}

export async function fetchState(cfg: ChainConfig = chainConfig()): Promise<ChainState> {
  const raw = await qeval(cfg, "StateJSON()");
  return JSON.parse(String(raw)) as ChainState;
}

export async function chainCommitment(cfg: ChainConfig, salt: string, digests: string): Promise<string> {
  const q = (s: string) => JSON.stringify(s);
  return String(await qeval(cfg, `ComputeCommitment(${q(salt)}, ${q(digests)})`));
}
