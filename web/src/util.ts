export const short = (a?: string | null, n = 6) => (a ? (a.length > n * 2 + 3 ? `${a.slice(0, n)}…${a.slice(-4)}` : a) : "");
export const no = (n: number) => `No.${String(n).padStart(3, "0")}`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const networkName = (chainId: string) => (chainId === "onyx-1" ? "Gno.land Onyx" : chainId === "gnoland-1" ? "Gno.land mainnet" : chainId);
