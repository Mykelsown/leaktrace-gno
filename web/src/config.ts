const env = import.meta.env;

export const config = {
  chainId: env.VITE_GNO_CHAIN_ID || "dev",
  rpc: (env.VITE_GNO_RPC || "http://127.0.0.1:26657").replace(/\/$/, ""),
  pkgPath: env.VITE_GNO_PKGPATH || "gno.land/r/g1mnp6f8vyn2djjr4wnxp9q222v2rp54uy3t9dur/leaktrace",
  gnoweb: (env.VITE_GNOWEB_URL || "http://127.0.0.1:8888").replace(/\/$/, ""),
  ai: (env.VITE_AI_URL || "http://localhost:8787").replace(/\/$/, ""),
  aiToken: env.VITE_AI_TOKEN || "",
};

// gnoweb link to a page of the realm, e.g. /r/addr/leaktrace:report/0
export function realmLink(sub = ""): string {
  const base = config.gnoweb + config.pkgPath.replace(/^gno\.land/, "");
  return sub ? `${base}:${sub}` : base;
}
