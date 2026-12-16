const env = import.meta.env;

export const config = {
  chainId: env.VITE_GNO_CHAIN_ID || "dev",
  rpc: (env.VITE_GNO_RPC || "http://127.0.0.1:26657").replace(/\/$/, ""),
  pkgPath: env.VITE_GNO_PKGPATH || "gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace",
  gnoweb: (env.VITE_GNOWEB_URL || "http://127.0.0.1:8888").replace(/\/$/, ""),
  ai: (env.VITE_AI_URL || "http://localhost:8787").replace(/\/$/, ""),
  aiToken: env.VITE_AI_TOKEN || "",
  // ugnot per transaction. Mainnet charges 1 ugnot per 1000 gas, so a 20M gas
  // call needs 20000; testnets are cheaper to overpay.
  gasFee: Number(env.VITE_GAS_FEE) || 1_000_000,
};

// gnoweb link to a page of the realm, e.g. /r/addr/leaktrace:report/0
export function realmLink(sub = ""): string {
  const base = config.gnoweb + config.pkgPath.replace(/^gno\.land/, "");
  return sub ? `${base}:${sub}` : base;
}
