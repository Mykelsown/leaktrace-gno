import { useState } from "react";
import { callRealm } from "../adena";
import { copyTicket, fetchCopy, newNonce, sha256File, type ChainLicense, type ChainReport } from "../api";
import { realmLink } from "../config";
import { useStore } from "../store";
import { useTx } from "../useTx";
import { no, plural } from "../util";
import { Icon, Print } from "./Icon";
import { Meter } from "./LeakPanel";
import { Sheet, Stamp } from "./Sheet";
import { TxStatus } from "./TxStatus";

export function PartnerPanel() {
  const { address, state } = useStore();
  if (!address || !state) return null;
  const mine = state.licenses.filter((l) => l.partner === address);
  const reports = state.reports.filter((r) => state.licenses[r.licenseId]?.partner === address);

  return (
    <div className="grid">
      <Sheet exhibit="B-01" title="My licenses" icon="key" note="Only your wallet can download your copy: you sign a one-time request on-chain, and that signature is your public receipt for the exact file.">
        <div className="wallet-print">
          <Print seed={address.toLowerCase()} size={64} />
          <div>
            <div className="typed small-text">WALLET PRINT</div>
            <div className="mono">{address.slice(0, 16)}…</div>
          </div>
        </div>
        {mine.length === 0 ? (
          <div className="blank">No licenses issued to this wallet.</div>
        ) : (
          <ul className="ledger">
            {mine.map((l) => (
              <Receipt key={l.id} l={l} />
            ))}
          </ul>
        )}
      </Sheet>

      <Sheet exhibit="B-02" title="Reports naming me" icon="stamp" note="You get one public reply per report. It sits next to the report forever.">
        {reports.length === 0 ? (
          <div className="blank">No leak reports name your licenses.</div>
        ) : (
          <ul className="ledger">
            {reports.map((r) => (
              <Reply key={r.id} r={r} />
            ))}
          </ul>
        )}
      </Sheet>
    </div>
  );
}

function saveFile(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function Receipt({ l }: { l: ChainLicense }) {
  const { address, state, vault, refresh } = useStore();
  const tx = useTx();
  const [hash, setHash] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const leaked = state!.reports.some((r) => r.licenseId === l.id);
  // this license's copy in the owner's AI service, if it was made there
  const v = vault?.flatMap((d) => d.licenses).find((x) => x.chainLicenseId === l.id && x.partner === l.partner);
  const delivered = !!v?.delivery && l.copyHash === v.delivery.ticket;

  async function sign() {
    if (await tx.run(`Sign receipt for license ${no(l.id)}`, () => callRealm(address!, "AcknowledgeCopy", [l.id, hash!]))) refresh();
  }

  // One signature does both jobs: it proves this wallet asked for the copy,
  // and it binds the receipt to the copy's hash.
  async function getCopy() {
    const nonce = newNonce();
    const ticket = await copyTicket(v!.copyHash, nonce);
    const ok = await tx.run(`Sign request for my copy under license ${no(l.id)}`, async () => {
      const r = await callRealm(address!, "AcknowledgeCopy", [l.id, ticket]);
      const blob = await fetchCopy(v!.id, nonce).catch((e) => {
        throw new Error(`Your request is signed, but the download failed: ${(e as Error).message}. Press Get my copy to try again.`);
      });
      if ((await sha256File(blob)) !== v!.copyHash) throw new Error("The file does not match the copy hash on record, so it was not saved.");
      saveFile(blob, `${l.label.replace(/[^\w-]+/g, "_")}-copy.csv`);
      return r;
    });
    if (ok) refresh();
  }

  return (
    <li className={`entry stack ${leaked ? "flagged" : ""}`}>
      <div className="entry-row">
        <span className="entry-no">{no(l.id)}</span>
        <div className="entry-main">
          <div className="entry-title">
            {state!.datasets[l.datasetId]?.name}
            {l.status === "active" ? <Stamp tone="ok">Active</Stamp> : <Stamp tone="bad">{l.status}</Stamp>}
            {leaked && <Stamp tone="bad">Leaked</Stamp>}
          </div>
          <div className="entry-sub">
            As {l.label} ·{" "}
            {delivered ? (
              <>
                signed for and downloaded copy {v!.copyHash.slice(0, 12)}… at BLK {l.ackHeight} ({plural(l.ackCount, "receipt")})
              </>
            ) : l.ackHeight ? (
              <>
                signed for copy {l.copyHash.slice(0, 12)}… at BLK {l.ackHeight} ({plural(l.ackCount, "receipt")})
              </>
            ) : (
              "copy not downloaded yet"
            )}
          </div>
        </div>
      </div>
      {l.status === "active" && v && (
        <div className="inline-form">
          <button className="small" disabled={tx.busy} onClick={getCopy}>
            <Icon name="download" size={15} /> {delivered ? "Download my copy again" : "Get my copy"}
          </button>
        </div>
      )}
      {l.status === "active" && !v && (
        <div className="inline-form">
          <label className="attach slim">
            <input
              type="file"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                setFileName(f?.name ?? "");
                setHash(f ? await sha256File(f) : null);
              }}
            />
            <Icon name="clip" size={16} />
            <span>{fileName || "Attach the copy you received (hashed in your browser)"}</span>
          </label>
          <button className="small brown" disabled={!hash || tx.busy} onClick={sign}>
            Sign receipt
          </button>
        </div>
      )}
      <TxStatus state={tx.state} />
    </li>
  );
}

function Reply({ r }: { r: ChainReport }) {
  const { address, state, refresh } = useStore();
  const tx = useTx();
  const [text, setText] = useState("");

  async function post() {
    if (await tx.run(`Reply to report ${no(r.id)}`, () => callRealm(address!, "RespondToReport", [r.id, text.trim()]))) refresh();
  }

  return (
    <li className="entry flagged stack">
      <div className="entry-row">
        <Icon name="alert" size={18} className="leak-icon" />
        <div className="entry-main">
          <div className="entry-title">
            <a href={realmLink(`report/${r.id}`)} target="_blank" rel="noreferrer">
              Report {no(r.id)}
            </a>
            {r.verified && <Stamp tone="bad">Verified</Stamp>}
          </div>
          <div className="entry-sub">
            {state!.datasets[r.datasetId]?.name} · {r.matched}/{r.total} canaries · BLK {r.height}
          </div>
        </div>
        <Meter value={r.confidence} />
      </div>
      {r.note && <p className="entry-note">{r.note}</p>}
      {r.response ? (
        <blockquote className="reply">
          <span className="typed">Your reply:</span> {r.response}
        </blockquote>
      ) : (
        <>
          <label>
            Your one public reply ({text.length}/500)
            <textarea rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button className="small" disabled={!text.trim() || tx.busy} onClick={post}>
            Post reply
          </button>
        </>
      )}
      <TxStatus state={tx.state} />
    </li>
  );
}
