import { useState } from "react";
import { callRealm } from "../adena";
import { sha256File, type ChainLicense, type ChainReport } from "../api";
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
      <Sheet exhibit="B-01" title="My licenses" icon="key" note="Sign for the exact file you received. The receipt is public and can't be undone.">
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

function Receipt({ l }: { l: ChainLicense }) {
  const { address, state, refresh } = useStore();
  const tx = useTx();
  const [hash, setHash] = useState<string | null>(null);
  const [fileName, setFileName] = useState("");
  const leaked = state!.reports.some((r) => r.licenseId === l.id);

  async function sign() {
    if (await tx.run(`Sign receipt for license ${no(l.id)}`, () => callRealm(address!, "AcknowledgeCopy", [l.id, hash!]))) refresh();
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
            {l.ackHeight ? (
              <>
                signed for copy {l.copyHash.slice(0, 12)}… at BLK {l.ackHeight} ({plural(l.ackCount, "receipt")})
              </>
            ) : (
              "no receipt signed yet"
            )}
          </div>
        </div>
      </div>
      {l.status === "active" && (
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
