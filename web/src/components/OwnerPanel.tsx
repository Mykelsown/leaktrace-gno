import { useState } from "react";
import { callRealm } from "../adena";
import { ai, chainState, type ScanResult, type VaultDataset, type VaultLicense } from "../api";
import { realmLink } from "../config";
import { useStore } from "../store";
import { useTx } from "../useTx";
import { no, plural, short } from "../util";
import { Icon } from "./Icon";
import { Meter } from "./LeakPanel";
import { ReportFiler } from "./ReportFiler";
import { Note, Sheet, Stamp } from "./Sheet";
import { TxStatus } from "./TxStatus";

// After a tx lands, find the new record on-chain by what only it has.
async function linkDataset(d: VaultDataset, owner: string) {
  for (let i = 0; i < 5; i++) {
    const s = await chainState();
    const match = [...s.datasets].reverse().find((x) => x.dataHash === d.dataHash && x.owner === owner);
    if (match) return void (await ai("POST", `/api/datasets/${d.id}/link`, { chainDatasetId: match.id }));
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error("Filed, but the dataset is not visible on-chain yet. Use “File on-chain” in a moment; it links the record if it is there.");
}

async function linkLicense(l: VaultLicense) {
  for (let i = 0; i < 5; i++) {
    const s = await chainState();
    const match = s.licenses.find((x) => x.commitment === l.commitment);
    if (match) return void (await ai("POST", `/api/licenses/${l.id}/link`, { chainLicenseId: match.id }));
    await new Promise((r) => setTimeout(r, 2500));
  }
  throw new Error("Issued, but the license is not visible on-chain yet. Use the sync button in a moment; it links the record if it is there.");
}

// A vault record that never reached the chain (the signature was rejected,
// or it was made straight through the AI service): link it if it is already
// there, otherwise sign it now.
async function putDatasetOnChain(d: VaultDataset, owner: string) {
  const s = await chainState();
  const match = [...s.datasets].reverse().find((x) => x.dataHash === d.dataHash && x.owner === owner);
  if (match) {
    await ai("POST", `/api/datasets/${d.id}/link`, { chainDatasetId: match.id });
    return { found: `Already on-chain as dataset ${no(match.id)}; linked.` };
  }
  const r = await callRealm(owner, "RegisterDataset", [d.name, d.dataHash, d.rows]);
  await linkDataset(d, owner);
  return r;
}

async function putLicenseOnChain(l: VaultLicense, chainDatasetId: number, owner: string) {
  const s = await chainState();
  const match = s.licenses.find((x) => x.commitment === l.commitment);
  if (match) {
    await ai("POST", `/api/licenses/${l.id}/link`, { chainLicenseId: match.id });
    return { found: `Already on-chain as license ${no(match.id)}; linked.` };
  }
  const held = s.licenses.find((x) => x.datasetId === chainDatasetId && x.partner === l.partner && x.status === "active");
  if (held) throw new Error(`This wallet already holds license ${no(held.id)} ("${held.label}") for this dataset, so this one was not issued. Revoke that license first.`);
  const r = await callRealm(owner, "IssueLicense", [chainDatasetId, l.partner, l.label, l.commitment]);
  await linkLicense(l);
  return r;
}

export function OwnerPanel() {
  const { address, vault, health } = useStore();
  if (!address) return null;
  if (!health || !vault)
    return (
      <Note kind="warn">
        The data owner tools run in the owner's AI service, which holds the canaries and salts. It is not answering yet; it may be waking
        up. Try again in a minute.
      </Note>
    );
  return (
    <div className="grid">
      <FileSheet />
      <RegisterSheet />
      <SweepSheet />
    </div>
  );
}

function FileSheet() {
  const { address, vault, state, refresh } = useStore();
  const fileTx = useTx();
  const licTx = useTx();
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState("");
  const [formError, setFormError] = useState("");
  const mine = (vault ?? []).filter((d) => d.chainDatasetId !== null && state?.datasets[d.chainDatasetId]?.owner === address);
  const [issue, setIssue] = useState({ datasetId: "", partner: "", label: "", canaries: "5" });

  async function fileDataset() {
    setFormError("");
    if (!file) return setFormError("Attach a CSV first.");
    const title = name.trim() || file.name.replace(/\.[^.]+$/, "");
    const ok = await fileTx.run(`File ${title} on-chain`, async () => {
      const d = await ai<VaultDataset>("POST", "/api/datasets", { name: title, csv: await file.text() });
      const r = await callRealm(address!, "RegisterDataset", [d.name, d.dataHash, d.rows]);
      await linkDataset(d, address!);
      return r;
    });
    if (ok) {
      setFile(null);
      setName("");
      refresh();
    }
  }

  async function issueLicense() {
    setFormError("");
    const d = mine.find((x) => x.id === issue.datasetId) ?? mine[0];
    const n = Number(issue.canaries);
    if (!d) return setFormError("File a dataset on-chain first.");
    if (!/^g1[0-9a-z]{38}$/.test(issue.partner)) return setFormError("Partner wallet must be a g1… address.");
    if (!issue.label.trim()) return setFormError("Give the partner a name.");
    if (!(n >= 2 && n <= 16)) return setFormError("Use between 2 and 16 canaries.");
    // one license per wallet per dataset; the AI service checks this too
    const held = state?.licenses.find((x) => x.datasetId === d.chainDatasetId && x.partner === issue.partner && x.status === "active");
    if (held) return setFormError(`This wallet already holds license ${no(held.id)} ("${held.label}") for this dataset. Revoke it first to issue a new one.`);
    if (d.licenses.some((l) => l.partner === issue.partner && l.chainLicenseId === null))
      return setFormError("A license for this wallet is prepared but not on-chain yet. Put that one on-chain from the case register instead.");
    const ok = await licTx.run(`Issue license to ${issue.label.trim()}`, async () => {
      const l = await ai<VaultLicense>("POST", `/api/datasets/${d.id}/licenses`, { partner: issue.partner, label: issue.label.trim(), canaries: n });
      const r = await callRealm(address!, "IssueLicense", [d.chainDatasetId!, l.partner, l.label, l.commitment]);
      await linkLicense(l);
      return r;
    });
    if (ok) {
      setIssue({ ...issue, partner: "", label: "" });
      refresh();
    }
  }

  return (
    <Sheet exhibit="A-01" title="File a dataset" icon="file" note="The file stays in the owner's vault. Only its sha256 hash goes on Gno.land.">
      <label className="attach">
        <input type="file" accept=".csv,text/csv" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <Icon name="clip" size={20} />
        <span>{file ? file.name : "Attach a CSV"}</span>
        {file && <span className="typed small-text">{(file.size / 1024).toFixed(1)} KB</span>}
      </label>
      <label>
        Dataset name
        <input placeholder="Lagos customers Q4" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="block" disabled={!file || fileTx.busy} onClick={fileDataset}>
        <Icon name="upload" size={18} /> Hash and file on-chain
      </button>
      <TxStatus state={fileTx.state} />

      <div className="sheet-sub">A-02 · Issue a partner license</div>
      <div className="row">
        <label>
          Dataset
          <select value={issue.datasetId} onChange={(e) => setIssue({ ...issue, datasetId: e.target.value })}>
            {mine.length === 0 && <option value="">None filed by this wallet</option>}
            {mine.map((d) => (
              <option key={d.id} value={d.id}>
                {no(d.chainDatasetId!)} {d.name}
              </option>
            ))}
          </select>
        </label>
        <label className="unit">
          Canaries
          <input inputMode="numeric" value={issue.canaries} onChange={(e) => setIssue({ ...issue, canaries: e.target.value })} />
          <span>rows</span>
        </label>
      </div>
      <label>
        Partner wallet
        <input className="mono" placeholder="g1…" value={issue.partner} onChange={(e) => setIssue({ ...issue, partner: e.target.value.trim() })} />
      </label>
      <label>
        Partner name, stored on-chain
        <input placeholder="Courier Co" maxLength={80} value={issue.label} onChange={(e) => setIssue({ ...issue, label: e.target.value })} />
      </label>
      <button className="block brown" disabled={licTx.busy || mine.length === 0} onClick={issueLicense}>
        <Icon name="key" size={18} /> Seed canaries and issue license
      </button>
      {formError && <Note kind="error">{formError}</Note>}
      <TxStatus state={licTx.state} />
    </Sheet>
  );
}

function RegisterSheet() {
  const { address, vault, state, refresh } = useStore();
  const tx = useTx();
  const mine = (vault ?? []).filter((d) => d.chainDatasetId === null || state?.datasets[d.chainDatasetId]?.owner === address);

  async function revoke(id: number, label: string) {
    if (!window.confirm(`Revoke license ${no(id)} for ${label}? This is permanent.`)) return;
    if (await tx.run(`Revoke license ${no(id)}`, () => callRealm(address!, "RevokeLicense", [id]))) refresh();
  }

  return (
    <Sheet exhibit="A-03" title="Case register" icon="cabinet" note="Datasets filed by this wallet and the partners holding copies.">
      {mine.length === 0 ? (
        <div className="blank">No datasets filed by this wallet yet.</div>
      ) : (
        <ul className="ledger">
          {mine.map((d) => {
            const chain = d.chainDatasetId !== null ? state?.datasets[d.chainDatasetId] : undefined;
            return (
              <li key={d.id} className="entry stack">
                <div className="entry-row">
                  <span className="entry-no">{chain ? no(chain.id) : "No.---"}</span>
                  <div className="entry-main">
                    <div className="entry-title">
                      {chain ? (
                        <a href={realmLink(`dataset/${chain.id}`)} target="_blank" rel="noreferrer">
                          {d.name}
                        </a>
                      ) : (
                        d.name
                      )}
                      {!chain && <Stamp tone="brown">Not on-chain</Stamp>}
                    </div>
                    <div className="entry-sub">
                      {d.rows} rows · {plural(d.licenses.length, "license")} · hash {d.dataHash.slice(0, 10)}…
                    </div>
                  </div>
                  {!chain && (
                    <button className="plain small" disabled={tx.busy} onClick={() => tx.run(`File ${d.name} on-chain`, () => putDatasetOnChain(d, address!)).then(refresh)}>
                      <Icon name="sync" size={15} /> File on-chain
                    </button>
                  )}
                </div>
                {d.licenses.map((l) => {
                  const c = l.chainLicenseId !== null ? state?.licenses[l.chainLicenseId] : undefined;
                  const leaked = c ? state!.reports.filter((r) => r.licenseId === c.id).length : 0;
                  const delivered = !!c && !!l.delivery && c.copyHash === l.delivery.ticket;
                  const wrongCopy = c && c.ackHeight > 0 && !delivered && c.copyHash !== l.copyHash;
                  return (
                    <div key={l.id} className={`entry sub-entry ${leaked ? "flagged" : ""}`}>
                      <span className="entry-no">{c ? no(c.id) : "No.---"}</span>
                      <div className="entry-main">
                        <div className="entry-title">
                          {l.label}
                          <span className="mono muted">{short(l.partner)}</span>
                          {!c ? <Stamp tone="brown">Not on-chain</Stamp> : c.status === "active" ? <Stamp tone="ok">Active</Stamp> : <Stamp tone="bad">{c.status}</Stamp>}
                          {leaked > 0 && <Stamp tone="bad">Leaked</Stamp>}
                        </div>
                        <div className="entry-sub">
                          {plural(l.canaryCount, "canary")} hidden{l.canaryAuthor === "claude" ? ", written by Claude" : ""} ·{" "}
                          {delivered
                            ? `partner signed for and downloaded the copy at BLK ${c!.ackHeight}`
                            : c?.ackHeight
                              ? `receipt signed at BLK ${c.ackHeight}`
                              : "copy not downloaded yet"}
                          {wrongCopy && <span className="warn-text"> · signed for a different file</span>}
                        </div>
                      </div>
                      <div className="entry-actions">
                        {!c && (
                          <button
                            className="plain small icon-only"
                            title={chain ? "Issue this license on-chain" : "File the dataset on-chain first"}
                            aria-label="Issue license on-chain"
                            disabled={tx.busy || !chain}
                            onClick={() => tx.run(`Issue license to ${l.label} on-chain`, () => putLicenseOnChain(l, chain!.id, address!)).then(refresh)}
                          >
                            <Icon name="sync" size={16} />
                          </button>
                        )}
                        {c?.status === "active" && (
                          <button className="danger small icon-only" title="Revoke license" aria-label="Revoke license" disabled={tx.busy} onClick={() => revoke(c.id, l.label)}>
                            <Icon name="revoke" size={16} />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
      )}
      <TxStatus state={tx.state} />
    </Sheet>
  );
}

function SweepSheet() {
  const { address, vault, state } = useStore();
  const mine = (vault ?? []).filter((d) => d.chainDatasetId !== null && d.licenses.length > 0 && state?.datasets[d.chainDatasetId]?.owner === address);
  const [datasetId, setDatasetId] = useState("");
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState<ScanResult | null>(null);
  const [error, setError] = useState("");
  const d = mine.find((x) => x.id === datasetId) ?? mine[0];

  async function sweep() {
    if (!d) return;
    setBusy(true);
    setError("");
    setScan(null);
    try {
      setScan(await ai<ScanResult>("POST", `/api/datasets/${d.id}/scan`));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet exhibit="A-04" title="Sweep for leaks" icon="seismo" note="Searches the sources the AI service can reach for this dataset's canaries.">
      {mine.length === 0 ? (
        <div className="blank">License a filed dataset first; the sweep looks for its partners' canaries.</div>
      ) : (
        <>
          <label>
            Dataset
            <select value={d?.id ?? ""} onChange={(e) => setDatasetId(e.target.value)}>
              {mine.map((x) => (
                <option key={x.id} value={x.id}>
                  {no(x.chainDatasetId!)} {x.name}
                </option>
              ))}
            </select>
          </label>
          <button className="plain block" disabled={busy} onClick={sweep}>
            <Icon name="magnifier" size={18} /> {busy ? "Sweeping…" : "Sweep the internet"}
          </button>
        </>
      )}
      {error && <Note kind="error">{error}</Note>}
      {scan && (
        <>
          <ul className="ledger">
            {scan.sources.map((s) => (
              <li key={s.source} className="entry">
                <span className="entry-no">{s.status === "checked" ? "[x]" : s.status === "error" ? "[!]" : "[ ]"}</span>
                <div className="entry-main">
                  <div className="entry-title">{s.source}</div>
                  <div className="entry-sub">{s.detail}</div>
                </div>
              </li>
            ))}
          </ul>
          {scan.verdict === "match_found" ? (
            <div className="report">
              <h3>
                Sweep report <span className="big-stamp">Found</span>
              </h3>
              <p>{scan.summary}</p>
              <dl>
                {scan.evidence.map((e) => (
                  <div key={e.url} style={{ display: "contents" }}>
                    <dt>{e.source}</dt>
                    <dd>
                      {e.title} → <b>{e.match.label}</b> ({e.match.matched}/{e.match.total}) <Meter value={e.match.confidence} />
                    </dd>
                  </div>
                ))}
              </dl>
              {scan.draft && scan.reveal && <ReportFiler draft={scan.draft} reveal={scan.reveal} />}
            </div>
          ) : (
            <Note kind="ok">{scan.summary} No match never means “not leaked”; only reachable public sources are checked.</Note>
          )}
        </>
      )}
    </Sheet>
  );
}
