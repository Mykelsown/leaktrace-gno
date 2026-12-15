import { useState } from "react";
import { callRealm } from "../adena";
import type { Draft, Reveal } from "../api";
import { useStore } from "../store";
import { useTx } from "../useTx";
import { no } from "../util";
import { Note } from "./Sheet";
import { TxStatus } from "./TxStatus";

/**
 * The draft report on paper. The owner edits the note and files it with their
 * wallet; the realm recomputes the commitment from the revealed salt and
 * digests and rejects the report if they do not match the license.
 */
export function ReportFiler({ draft, reveal }: { draft: Draft; reveal: Reveal }) {
  const { address, state, refresh } = useStore();
  const tx = useTx();
  const [note, setNote] = useState(draft.note);
  const [source, setSource] = useState(draft.source);
  const [filed, setFiled] = useState(false);

  if (draft.licenseId < 0) return <Note kind="warn">This license was never linked to an on-chain license, so it cannot be reported.</Note>;
  const lic = state?.licenses[draft.licenseId];
  const ds = lic ? state?.datasets[lic.datasetId] : undefined;
  const isOwner = !!address && ds?.owner === address;

  async function file() {
    const ok = await tx.run(`File leak report against license ${no(draft.licenseId)}`, async () =>
      callRealm(
        address!,
        "FileLeakReport",
        [draft.licenseId, reveal.salt, reveal.digests, draft.matched, draft.confidence, draft.evidenceHash, source, note],
        40_000_000,
      ),
    );
    if (ok) {
      setFiled(true);
      refresh();
    }
  }

  return (
    <div className="filer">
      <div className="sheet-sub">Draft for the public record</div>
      <ul className="facts">
        {draft.facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <label>
        Public note ({note.length}/500) · drafted by {draft.author}
        <textarea rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <label>
        Where it was found
        <input maxLength={280} value={source} onChange={(e) => setSource(e.target.value)} />
      </label>
      <p className="typed small-text muted">
        Filing reveals this license's salt and canary digests. Evidence hash {draft.evidenceHash.slice(0, 16)}…
      </p>
      {!address ? (
        <Note kind="warn">Connect Adena as the dataset owner to file this report.</Note>
      ) : !isOwner ? (
        <Note kind="warn">Only the dataset owner ({ds?.owner.slice(0, 10)}…) can file this report.</Note>
      ) : (
        <button className="block" disabled={tx.busy || filed} onClick={file}>
          {filed ? "Filed on-chain" : "Sign and file on-chain"}
        </button>
      )}
      <TxStatus state={tx.state} />
    </div>
  );
}
