import { useState } from "react";
import { ai, sha256File, type MatchResult } from "../api";
import { realmLink } from "../config";
import { useStore } from "../store";
import { no } from "../util";
import { Icon, Print } from "./Icon";
import { ReportFiler } from "./ReportFiler";
import { Note, Sheet, Stamp } from "./Sheet";

export function Meter({ value }: { value: number }) {
  const tone = value >= 90 ? "bad" : value >= 60 ? "warn" : "";
  return (
    <span className={`meter ${tone}`} title={`${value}% confidence`}>
      <span className="track">
        <span style={{ width: `${value}%` }} />
      </span>
      <b>{value}%</b>
    </span>
  );
}

export function LeakPanel() {
  const { vault, state } = useStore();
  const [datasetId, setDatasetId] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [fileName, setFileName] = useState("");
  const [result, setResult] = useState<MatchResult | null>(null);
  const [error, setError] = useState("");

  const onChainVault = (vault ?? []).filter((d) => d.chainDatasetId !== null);
  const ds = onChainVault.find((d) => d.id === datasetId) ?? onChainVault[0];

  async function check(file: File | undefined) {
    if (!file || !ds) return;
    setBusy(true);
    setFileName(file.name);
    setError("");
    setResult(null);
    try {
      const csv = await file.text();
      setResult(
        await ai<MatchResult>("POST", `/api/datasets/${ds.id}/match`, {
          csv,
          source: source || `Uploaded file: ${file.name}`,
          evidenceHash: await sha256File(file),
        }),
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const reports = [...(state?.reports ?? [])].reverse();

  return (
    <div className="grid">
      <Sheet
        exhibit="C-01"
        title="Examine a file"
        icon="magnifier"
        note="Every partner copy hides canary records unique to that partner. Put a suspect file on the bench."
      >
        {!vault ? (
          <Note kind="warn">The owner's AI service is offline, so files cannot be examined right now.</Note>
        ) : onChainVault.length === 0 ? (
          <div className="blank">No datasets filed on-chain yet.</div>
        ) : (
          <>
            <div className="row">
              <label>
                Dataset
                <select value={ds?.id ?? ""} onChange={(e) => setDatasetId(e.target.value)}>
                  {onChainVault.map((d) => (
                    <option key={d.id} value={d.id}>
                      {no(d.chainDatasetId!)} {d.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Where it was found
                <input placeholder="https://… (optional)" maxLength={280} value={source} onChange={(e) => setSource(e.target.value)} />
              </label>
            </div>
            <label
              className={`bench ${busy ? "busy" : ""} ${drag ? "drag" : ""}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                check(e.dataTransfer.files?.[0]);
              }}
            >
              <input
                type="file"
                accept=".csv,.tsv,.txt,text/csv,text/plain"
                onChange={(e) => {
                  check(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <span className="scan-bar" />
              <Print seed={fileName || "bench"} size={96} />
              <span className="bench-copy">
                <b>{busy ? "Examining…" : "Place file on bench"}</b>
                <span className="typed small-text">
                  {busy ? fileName : "Drop or pick a file · renamed columns, no header and reformatted values are fine"}
                </span>
              </span>
            </label>
          </>
        )}

        {error && <Note kind="error">{error}</Note>}
        {result && !result.best && (
          <Note kind="ok">
            No canaries from {ds?.name} in {fileName}. {result.rowsScanned} rows scanned; this copy did not come from a licensed partner.
          </Note>
        )}
        {result?.best && (
          <div className="report">
            <h3>
              Case report <span className="big-stamp">Traced</span>
            </h3>
            <dl>
              <dt>File</dt>
              <dd>{fileName}</dd>
              <dt>Traced to</dt>
              <dd>
                <b>{result.best.label}</b> · license {no(result.best.licenseId)}
              </dd>
              <dt>Evidence</dt>
              <dd>
                {result.best.matched} of {result.best.total} canaries found (rows {result.best.hits.map((h) => h.row).join(", ")})
              </dd>
              <dt>Confidence</dt>
              <dd>
                <Meter value={result.best.confidence} />
              </dd>
              <dt>Scanned</dt>
              <dd>
                {result.rowsScanned} rows · columns mapped by {result.mapper}
                {result.headerless && " · file had no header"}
              </dd>
              <dt>Mapping</dt>
              <dd className="chips">
                {Object.entries(result.mapping).map(([k, v]) => (
                  <span key={k}>
                    {k} → {v ?? "unmapped"}
                  </span>
                ))}
              </dd>
              {result.licenses.length > 1 && (
                <>
                  <dt>Other copies</dt>
                  <dd>
                    {result.licenses
                      .filter((l) => l !== result.best)
                      .map((l) => `${l.label} ${l.matched}/${l.total}`)
                      .join(" · ")}
                  </dd>
                </>
              )}
            </dl>
            {result.draft && result.reveal && <ReportFiler draft={result.draft} reveal={result.reveal} />}
          </div>
        )}
      </Sheet>

      <Sheet exhibit="C-02" title="Leak reports" icon="stamp" note="Permanent and public. Each one is checked by the realm before it is accepted.">
        {reports.length === 0 ? (
          <div className="blank">No leaks on record.</div>
        ) : (
          <ul className="ledger">
            {reports.map((r) => {
              const lic = state!.licenses[r.licenseId];
              return (
                <li className="entry flagged stack" key={r.id}>
                  <div className="entry-row">
                    <Icon name="alert" size={18} className="leak-icon" />
                    <div className="entry-main">
                      <div className="entry-title">
                        <a href={realmLink(`report/${r.id}`)} target="_blank" rel="noreferrer">
                          Report {no(r.id)}
                        </a>
                        <span>{lic?.label}</span>
                        {r.verified && <Stamp tone="bad">Verified</Stamp>}
                      </div>
                      <div className="entry-sub">
                        {state!.datasets[r.datasetId]?.name} · {r.matched}/{r.total} canaries · BLK {r.height}
                        {r.source && <> · {r.source}</>}
                      </div>
                    </div>
                    <Meter value={r.confidence} />
                  </div>
                  {r.response && (
                    <blockquote className="reply">
                      <span className="typed">{lic?.label} replied:</span> {r.response}
                    </blockquote>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Sheet>
    </div>
  );
}
