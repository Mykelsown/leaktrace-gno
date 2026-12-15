import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { connect } from "./adena";
import { ai, chainState, type ChainState, type Health, type VaultDataset } from "./api";
import { config, realmLink } from "./config";
import { Badge, Button, Card, Empty, Meter, Mono, short } from "./ui";
import { OwnerTab } from "./Owner";
import { PartnerTab } from "./Partner";
import { TraceTab } from "./Trace";

type Ctx = {
  address: string | null;
  state: ChainState | null;
  vault: VaultDataset[] | null;
  health: Health | null;
  refresh: () => Promise<{ state: ChainState | null; vault: VaultDataset[] | null }>;
  run: (label: string, fn: () => Promise<void>) => Promise<void>;
  busy: string | null;
};
const AppCtx = createContext<Ctx>(null!);
export const useApp = () => useContext(AppCtx);

type Tab = "ledger" | "owner" | "partner" | "trace";

export default function App() {
  const [address, setAddress] = useState<string | null>(null);
  const [state, setState] = useState<ChainState | null>(null);
  const [vault, setVault] = useState<VaultDataset[] | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [tab, setTab] = useState<Tab>("ledger");
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [chainErr, setChainErr] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    let s: ChainState | null = null;
    let v: VaultDataset[] | null = null;
    try {
      s = await chainState();
      setState(s);
      setChainErr(null);
    } catch (e) {
      setChainErr((e as Error).message);
    }
    try {
      v = await ai<VaultDataset[]>("GET", "/api/datasets");
      setVault(v);
    } catch {
      setVault(null);
    }
    return { state: s, vault: v };
  }, []);

  useEffect(() => {
    refresh();
    ai<Health>("GET", "/api/health").then(setHealth, () => setHealth(null));
  }, [refresh]);

  const run = useCallback(
    async (label: string, fn: () => Promise<void>) => {
      setBusy(label);
      setToast(null);
      try {
        await fn();
        setToast({ ok: true, text: `${label}: done` });
        await refresh();
      } catch (e) {
        setToast({ ok: false, text: `${label}: ${(e as Error).message}` });
      } finally {
        setBusy(null);
      }
    },
    [refresh],
  );

  const tabs: [Tab, string][] = [
    ["ledger", "Ledger"],
    ["owner", "Data owner"],
    ["partner", "Partner"],
    ["trace", "Trace a leak"],
  ];

  return (
    <AppCtx.Provider value={{ address, state, vault, health, refresh, run, busy }}>
      <div className="min-h-screen bg-stone-50 text-stone-900 dark:bg-stone-950 dark:text-stone-100">
        <header className="border-b border-stone-200 bg-white dark:border-stone-800 dark:bg-stone-900">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
            <div>
              <h1 className="text-lg font-bold tracking-tight">LeakTrace</h1>
              <p className="text-xs text-stone-500">Share data with partners. If it leaks, prove who leaked it.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge>{config.chainId}</Badge>
              <Badge tone={health ? "good" : "warn"}>{health ? `AI: ${health.ai}` : "AI service offline"}</Badge>
              {address ? (
                <Badge tone="good">{short(address)}</Badge>
              ) : (
                <Button onClick={() => connect().then(setAddress, (e) => setToast({ ok: false, text: e.message }))}>
                  Connect Adena
                </Button>
              )}
            </div>
          </div>
          <nav className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-4">
            {tabs.map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium ${
                  tab === id
                    ? "border-emerald-700 text-emerald-800 dark:text-emerald-400"
                    : "border-transparent text-stone-500 hover:text-stone-800 dark:hover:text-stone-200"
                }`}
              >
                {label}
              </button>
            ))}
          </nav>
        </header>

        <main className="mx-auto max-w-5xl space-y-5 px-4 py-6">
          {busy && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200">
              {busy}… approve in Adena if asked.
            </div>
          )}
          {toast && (
            <div
              className={`rounded-lg border px-4 py-2 text-sm ${
                toast.ok
                  ? "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200"
                  : "border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950 dark:text-red-200"
              }`}
            >
              {toast.text}
            </div>
          )}
          {chainErr && !state && (
            <Card>
              <p className="text-sm text-red-700">Could not read the realm at {config.rpc}: {chainErr}</p>
            </Card>
          )}
          {tab === "ledger" && <Ledger />}
          {tab === "owner" && <OwnerTab />}
          {tab === "partner" && <PartnerTab />}
          {tab === "trace" && <TraceTab />}
        </main>
        <footer className="mx-auto max-w-5xl px-4 pb-8 text-xs text-stone-500">
          Realm <Mono>{config.pkgPath}</Mono> ·{" "}
          <a className="underline" href={realmLink()} target="_blank" rel="noreferrer">
            open on gnoweb
          </a>
        </footer>
      </div>
    </AppCtx.Provider>
  );
}

function Ledger() {
  const { state } = useApp();
  if (!state) return <Empty>Loading the realm…</Empty>;
  const lic = (id: number) => state.licenses[id];
  return (
    <>
      <div className="grid grid-cols-3 gap-3">
        {[
          ["Datasets", state.datasets.length],
          ["Licenses", state.licenses.length],
          ["Leak reports", state.reports.length],
        ].map(([k, v]) => (
          <div key={k} className="rounded-xl border border-stone-200 bg-white p-4 dark:border-stone-800 dark:bg-stone-900">
            <div className="text-2xl font-semibold tabular-nums">{v}</div>
            <div className="text-xs text-stone-500">{k}</div>
          </div>
        ))}
      </div>

      <Card title="Leak reports">
        {state.reports.length === 0 && <Empty>No leaks reported yet.</Empty>}
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {[...state.reports].reverse().map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm">
                  <a className="font-medium underline" href={realmLink(`report/${r.id}`)} target="_blank" rel="noreferrer">
                    Report {r.id}
                  </a>{" "}
                  · {state.datasets[r.datasetId]?.name} traced to <strong>{lic(r.licenseId)?.label}</strong>
                </div>
                <div className="flex items-center gap-3">
                  {r.verified && <Badge tone="bad">verified on-chain</Badge>}
                  <Meter value={r.confidence} />
                </div>
              </div>
              <p className="mt-1 text-xs text-stone-500">
                {r.matched} of {r.total} canaries found · block {r.height}
                {r.source && <> · found at {r.source}</>}
              </p>
              {r.note && <p className="mt-1 text-sm text-stone-700 dark:text-stone-300">{r.note}</p>}
              {r.response && (
                <p className="mt-2 border-l-2 border-stone-300 pl-3 text-sm italic text-stone-600 dark:text-stone-400">
                  {lic(r.licenseId)?.label} replied: {r.response}
                </p>
              )}
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Datasets">
        {state.datasets.length === 0 && <Empty>No datasets yet.</Empty>}
        <ul className="space-y-4">
          {[...state.datasets].reverse().map((d) => (
            <li key={d.id}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <a className="font-medium underline" href={realmLink(`dataset/${d.id}`)} target="_blank" rel="noreferrer">
                  {d.name}
                </a>
                <span className="text-xs text-stone-500">
                  {d.rows} rows · owner {short(d.owner)} · block {d.height}
                </span>
              </div>
              {d.licenses.length > 0 && (
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="text-stone-500">
                      <tr>
                        <th className="py-1 pr-3 font-medium">#</th>
                        <th className="py-1 pr-3 font-medium">Partner</th>
                        <th className="py-1 pr-3 font-medium">Address</th>
                        <th className="py-1 pr-3 font-medium">Status</th>
                        <th className="py-1 font-medium">Copy received</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.licenses.map((id) => {
                        const l = lic(id);
                        return (
                          <tr key={id} className="border-t border-stone-100 dark:border-stone-800">
                            <td className="py-1 pr-3">{l.id}</td>
                            <td className="py-1 pr-3">{l.label}</td>
                            <td className="py-1 pr-3">
                              <Mono>{short(l.partner)}</Mono>
                            </td>
                            <td className="py-1 pr-3">
                              <Badge tone={l.status === "active" ? "good" : "neutral"}>{l.status}</Badge>
                            </td>
                            <td className="py-1">{l.ackHeight ? `block ${l.ackHeight}` : "not yet"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </li>
          ))}
        </ul>
      </Card>
    </>
  );
}
