import { useState } from "react";
import { ai, sha256File, type MatchResult } from "./api";
import { useApp } from "./App";
import { ReportFiler } from "./ReportFiler";
import { Badge, Button, Card, Empty, Field, inputCls, Meter } from "./ui";

export function TraceTab() {
  const { vault } = useApp();
  const [datasetId, setDatasetId] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [result, setResult] = useState<MatchResult | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [working, setWorking] = useState(false);

  if (!vault) return <Empty>The AI service is offline. Start it with: cd ai && npm start</Empty>;
  const ds = vault.find((d) => d.id === datasetId) ?? vault[0];

  return (
    <>
      <Card title="Trace a leaked file">
        <form
          className="grid gap-3 sm:grid-cols-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!file || !ds) return;
            setWorking(true);
            setErr(null);
            setResult(null);
            try {
              const csv = await file.text();
              setResult(
                await ai<MatchResult>("POST", `/api/datasets/${ds.id}/match`, { csv, source, evidenceHash: await sha256File(file) }),
              );
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setWorking(false);
            }
          }}
        >
          <Field label="Dataset">
            <select className={inputCls} value={ds?.id ?? ""} onChange={(e) => setDatasetId(e.target.value)}>
              {vault.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Leaked file" hint="Renamed columns, missing header, reformatted values and partial samples are fine.">
            <input className={inputCls} type="file" required onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          </Field>
          <Field label="Where it was found (optional)">
            <input className={inputCls} maxLength={280} value={source} onChange={(e) => setSource(e.target.value)} placeholder="https://…" />
          </Field>
          <div className="flex items-end">
            <Button type="submit" disabled={working || !file || !ds}>
              {working ? "Matching…" : "Find the leaker"}
            </Button>
          </div>
        </form>
        {err && <p className="mt-3 text-sm text-red-700">{err}</p>}
      </Card>

      {result && (
        <Card
          title={
            <span className="flex items-center gap-2">
              Result
              <Badge tone={result.best ? "bad" : "good"}>{result.best ? `Traced to ${result.best.label}` : "No canaries found"}</Badge>
            </span>
          }
        >
          <p className="mb-3 text-xs text-stone-500">
            {result.rowsScanned} rows scanned · column mapping by {result.mapper}
            {result.headerless && " · file had no header"}
          </p>
          <div className="mb-4 flex flex-wrap gap-1.5 text-xs">
            {Object.entries(result.mapping).map(([k, v]) => (
              <span key={k} className="rounded bg-stone-100 px-2 py-0.5 dark:bg-stone-800">
                {k} → {v ?? <em className="text-stone-400">unmapped</em>}
              </span>
            ))}
          </div>
          <table className="mb-4 w-full text-left text-sm">
            <thead className="text-xs text-stone-500">
              <tr>
                <th className="py-1 font-medium">Partner</th>
                <th className="py-1 font-medium">Canaries found</th>
                <th className="py-1 font-medium">Confidence</th>
              </tr>
            </thead>
            <tbody>
              {result.licenses.map((l) => (
                <tr key={l.key ?? l.licenseId} className="border-t border-stone-100 dark:border-stone-800">
                  <td className="py-1.5">{l.label}</td>
                  <td className="py-1.5 tabular-nums">
                    {l.matched} / {l.total}
                    {l.hits.length > 0 && <span className="text-xs text-stone-500"> (rows {l.hits.map((h) => h.row).join(", ")})</span>}
                  </td>
                  <td className="py-1.5">
                    <Meter value={l.confidence} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {result.draft && result.reveal && <ReportFiler draft={result.draft} reveal={result.reveal} />}
        </Card>
      )}
    </>
  );
}
