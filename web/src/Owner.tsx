import { useState } from "react";
import { callRealm } from "./adena";
import { ai, chainState, copyUrl, type ScanResult, type VaultDataset, type VaultLicense } from "./api";
import { useApp } from "./App";
import { ReportFiler } from "./ReportFiler";
import { Badge, Button, Card, Empty, Field, inputCls, Meter, Mono, short } from "./ui";

export function OwnerTab() {
  const { vault, health } = useApp();
  if (!health) {
    return (
      <Card title="AI service offline">
        <p className="text-sm text-stone-600">
          The data owner tools run in your own LeakTrace AI service (it holds the canaries and salts). Start it with{" "}
          <Mono>cd ai && npm start</Mono>.
        </p>
      </Card>
    );
  }
  return (
    <>
      <RegisterForm />
      {vault?.length === 0 && <Empty>No datasets in your vault yet.</Empty>}
      {[...(vault ?? [])].reverse().map((d) => (
        <DatasetCard key={d.id} d={d} />
      ))}
    </>
  );
}

function RegisterForm() {
  const { address, run, busy } = useApp();
  const [name, setName] = useState("");
  const [file, setFile] = useState<File | null>(null);

  return (
    <Card title="Register a dataset">
      <form
        className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
        onSubmit={(e) => {
          e.preventDefault();
          if (!file || !address) return;
          run("Registering dataset", async () => {
            const csv = await file.text();
            const d = await ai<VaultDataset>("POST", "/api/datasets", { name, csv });
            await callRealm(address, "RegisterDataset", [d.name, d.dataHash, d.rows]);
            await linkDataset(d, address);
            setName("");
            setFile(null);
          });
        }}
      >
        <Field label="Name">
          <input className={inputCls} required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="Lagos customers Q4" />
        </Field>
        <Field label="Master file (CSV)" hint="Only its sha256 goes on-chain.">
          <input className={inputCls} type="file" accept=".csv,text/csv" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </Field>
        <Button type="submit" disabled={!address || !!busy}>
          {address ? "Register" : "Connect Adena first"}
        </Button>
      </form>
    </Card>
  );
}

// After a tx confirms, find the new record on-chain by what only it has.
async function linkDataset(d: VaultDataset, owner: string) {
  const s = await chainState();
  const match = [...s.datasets].reverse().find((x) => x.dataHash === d.dataHash && x.owner === owner);
  if (!match) throw new Error("registered, but the dataset is not visible on-chain yet; refresh in a moment");
  await ai("POST", `/api/datasets/${d.id}/link`, { chainDatasetId: match.id });
}

async function linkLicense(l: VaultLicense) {
  const s = await chainState();
  const match = s.licenses.find((x) => x.commitment === l.commitment);
  if (!match) throw new Error("issued, but the license is not visible on-chain yet; refresh in a moment");
  await ai("POST", `/api/licenses/${l.id}/link`, { chainLicenseId: match.id });
}

function DatasetCard({ d }: { d: VaultDataset }) {
  const { address, state, run, busy } = useApp();
  const [partner, setPartner] = useState("");
  const [label, setLabel] = useState("");
  const [count, setCount] = useState(5);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [scanning, setScanning] = useState(false);
  const [scanErr, setScanErr] = useState<string | null>(null);

  const onChain = d.chainDatasetId !== null ? state?.datasets[d.chainDatasetId] : undefined;
  const chainLic = (id: number | null) => (id === null ? undefined : state?.licenses[id]);
  const isOwner = !!address && onChain?.owner === address;

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          {d.name}
          {d.chainDatasetId === null ? <Badge tone="warn">not on-chain</Badge> : <Badge tone="good">dataset {d.chainDatasetId}</Badge>}
        </span>
      }
      action={
        <Button
          kind="secondary"
          disabled={scanning || d.licenses.length === 0}
          onClick={async () => {
            setScanning(true);
            setScanErr(null);
            try {
              setScan(await ai<ScanResult>("POST", `/api/datasets/${d.id}/scan`));
            } catch (e) {
              setScanErr((e as Error).message);
            } finally {
              setScanning(false);
            }
          }}
        >
          {scanning ? "Searching…" : "Confirm data leak from internet"}
        </Button>
      }
    >
      <p className="mb-3 text-xs text-stone-500">
        {d.rows} rows · {d.profile.length} columns ({d.profile.map((p) => `${p.name}:${p.kind}`).join(", ")}) · hash{" "}
        <Mono>{short(d.dataHash, 8)}</Mono>
      </p>

      {d.chainDatasetId === null && address && (
        <div className="mb-4">
          <Button disabled={!!busy} onClick={() => run("Linking dataset", () => linkDataset(d, address))}>
            Find on-chain record
          </Button>
        </div>
      )}

      {scanErr && <p className="mb-3 text-sm text-red-700">{scanErr}</p>}
      {scan && <ScanPanel scan={scan} />}

      <h3 className="mb-2 mt-2 text-sm font-semibold">Partner licenses</h3>
      {d.licenses.length === 0 && <Empty>No licenses yet.</Empty>}
      <ul className="mb-4 divide-y divide-stone-100 dark:divide-stone-800">
        {d.licenses.map((l) => {
          const c = chainLic(l.chainLicenseId);
          return (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <span className="font-medium">{l.label}</span> <Mono>{short(l.partner)}</Mono>
                <div className="text-xs text-stone-500">
                  {l.canaryCount} canaries ·{" "}
                  {c ? (
                    <>
                      license {c.id} · {c.status} · {c.ackHeight ? `partner signed at block ${c.ackHeight}` : "not acknowledged yet"}
                      {c.ackHeight > 0 && c.copyHash !== l.copyHash && <span className="text-amber-700"> · acknowledged a different file</span>}
                    </>
                  ) : (
                    "not on-chain"
                  )}
                </div>
              </div>
              <div className="flex gap-2">
                <a
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-xs font-medium hover:bg-stone-50 dark:border-stone-700 dark:hover:bg-stone-800"
                  href={copyUrl(l.id)}
                >
                  Download partner copy
                </a>
                {!c && isOwner && (
                  <Button kind="secondary" disabled={!!busy} onClick={() => run("Linking license", () => linkLicense(l))}>
                    Find on-chain
                  </Button>
                )}
                {c?.status === "active" && isOwner && (
                  <Button kind="danger" disabled={!!busy} onClick={() => run("Revoking license", async () => void (await callRealm(address!, "RevokeLicense", [c.id])))}>
                    Revoke
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {d.chainDatasetId !== null && (
        <form
          className="grid gap-3 rounded-lg bg-stone-50 p-3 sm:grid-cols-[2fr_1fr_80px_auto] sm:items-end dark:bg-stone-950"
          onSubmit={(e) => {
            e.preventDefault();
            run("Issuing license", async () => {
              const l = await ai<VaultLicense>("POST", `/api/datasets/${d.id}/licenses`, { partner, label, canaries: count });
              await callRealm(address!, "IssueLicense", [d.chainDatasetId!, l.partner, l.label, l.commitment]);
              await linkLicense(l);
              setPartner("");
              setLabel("");
            });
          }}
        >
          <Field label="Partner address">
            <input className={inputCls} required pattern="g1[0-9a-z]{38}" value={partner} onChange={(e) => setPartner(e.target.value.trim())} placeholder="g1…" />
          </Field>
          <Field label="Partner name">
            <input className={inputCls} required maxLength={80} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Courier Co" />
          </Field>
          <Field label="Canaries">
            <input className={inputCls} type="number" min={2} max={16} value={count} onChange={(e) => setCount(Number(e.target.value))} />
          </Field>
          <Button type="submit" disabled={!isOwner || !!busy}>
            Issue license
          </Button>
        </form>
      )}
    </Card>
  );
}

function ScanPanel({ scan }: { scan: ScanResult }) {
  const found = scan.verdict === "match_found";
  return (
    <div className={`mb-4 space-y-3 rounded-lg border p-4 ${found ? "border-red-300" : "border-stone-200 dark:border-stone-800"}`}>
      <div className="flex items-center gap-2">
        <Badge tone={found ? "bad" : "good"}>{found ? "Match found" : "No match in the sources checked"}</Badge>
        <span className="text-xs text-stone-500">
          {scan.terms} canary terms · {new Date(scan.checkedAt).toLocaleString()}
        </span>
      </div>
      <p className="text-sm">{scan.summary}</p>
      <ul className="text-xs text-stone-600 dark:text-stone-400">
        {scan.sources.map((s) => (
          <li key={s.source}>
            <Badge tone={s.status === "checked" ? "good" : s.status === "error" ? "bad" : "neutral"}>{s.status}</Badge> {s.source}: {s.detail}
          </li>
        ))}
      </ul>
      {scan.evidence.map((e) => (
        <div key={e.url} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>
            {e.title} → <strong>{e.match.label}</strong> ({e.match.matched}/{e.match.total} canaries)
          </span>
          <Meter value={e.match.confidence} />
        </div>
      ))}
      {scan.draft && scan.reveal && <ReportFiler draft={scan.draft} reveal={scan.reveal} />}
      <p className="text-xs text-stone-500">Only public sources this service can reach are checked. "No match" never means "not leaked".</p>
    </div>
  );
}
