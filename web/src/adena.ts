// Thin wrapper over the Adena wallet's injected API (window.adena).

import { config } from "./config";

type AdenaResponse<T = any> = { code: number; status: "success" | "failure"; type: string; message: string; data: T };

interface Adena {
  AddEstablish(name: string): Promise<AdenaResponse>;
  GetAccount(): Promise<AdenaResponse<{ address: string; chainId: string; status: string }>>;
  SwitchNetwork(chainId: string): Promise<AdenaResponse>;
  AddNetwork(n: { chainId: string; chainName: string; rpcUrl: string }): Promise<AdenaResponse>;
  DoContract(tx: {
    messages: { type: string; value: Record<string, unknown> }[];
    gasFee: number;
    gasWanted: number;
    memo?: string;
  }): Promise<AdenaResponse<{ hash: string; height?: string }>>;
}

declare global {
  interface Window {
    adena?: Adena;
  }
}

function wallet(): Adena {
  if (!window.adena) throw new Error("Adena wallet not found. Install it from adena.app and reload.");
  return window.adena;
}

export async function connect(): Promise<string> {
  const w = wallet();
  await w.AddEstablish("LeakTrace");
  let acc = await w.GetAccount();
  if (acc.status !== "success") throw new Error(acc.message || "could not read the Adena account");
  if (acc.data.chainId !== config.chainId) {
    let sw = await w.SwitchNetwork(config.chainId);
    if (sw.status !== "success") {
      await w.AddNetwork({ chainId: config.chainId, chainName: config.chainId, rpcUrl: config.rpc });
      sw = await w.SwitchNetwork(config.chainId);
    }
    if (sw.status !== "success") throw new Error(`Switch Adena to the ${config.chainId} network and try again.`);
    acc = await w.GetAccount();
  }
  return acc.data.address;
}

// Calls a realm function. Every argument is passed as a string, as gnokey does.
export async function callRealm(caller: string, func: string, args: (string | number)[], gasWanted = 20_000_000) {
  const res = await wallet().DoContract({
    messages: [
      {
        type: "/vm.m_call",
        value: { caller, send: "", pkg_path: config.pkgPath, func, args: args.map(String) },
      },
    ],
    gasFee: config.gasFee,
    gasWanted,
  });
  if (res.status !== "success") {
    throw new Error(cleanError(res.message || res.type));
  }
  return res.data;
}

// Realm panics come back wrapped in VM noise; keep the readable part.
function cleanError(msg: string): string {
  const m = msg.match(/panic: ([^\n]+)/) || msg.match(/msg: ([^\n]+)/);
  return (m ? m[1] : msg).slice(0, 300);
}
