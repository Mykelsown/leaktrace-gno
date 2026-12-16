import { useState } from "react";

// One wallet action, from the Adena prompt to the block. Adena returns only
// after the transaction is in a block, so "pending" covers sign + broadcast.
export type TxPhase = "idle" | "wallet" | "confirmed" | "failed";
export type TxState = { phase: TxPhase; label?: string; hash?: string; height?: string; error?: string; found?: string };

export function friendlyError(e: unknown): string {
  const msg = (e as Error)?.message ?? String(e);
  if (/reject|denied|cancel/i.test(msg)) return "You rejected the request in Adena.";
  return msg;
}

export function useTx() {
  const [state, setState] = useState<TxState>({ phase: "idle" });

  // send performs the wallet call (and any follow-up work); returns true on success.
  // send may return { found } instead when the record was already on-chain
  // and nothing had to be signed.
  async function run(label: string, send: () => Promise<{ hash?: string; height?: string; found?: string } | void>): Promise<boolean> {
    setState({ phase: "wallet", label });
    try {
      const r = await send();
      setState({ phase: "confirmed", label, hash: r?.hash, height: r?.height, found: r?.found });
      return true;
    } catch (e) {
      setState({ phase: "failed", label, error: friendlyError(e) });
      return false;
    }
  }

  return { state, run, busy: state.phase === "wallet", reset: () => setState({ phase: "idle" }) };
}
