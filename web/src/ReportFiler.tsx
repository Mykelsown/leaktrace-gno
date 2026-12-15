import { useState } from "react";
import { callRealm } from "./adena";
import type { Draft, Reveal } from "./api";
import { useApp } from "./App";
import { Button, Field, inputCls, Mono } from "./ui";

// Shows the investigator's draft, lets the owner edit it, and files it with
// the owner's wallet. The realm checks the revealed canaries itself.
export function ReportFiler({ draft, reveal }: { draft: Draft; reveal: Reveal }) {
  const { address, run, busy } = useApp();
  const [note, setNote] = useState(draft.note);
  const [source, setSource] = useState(draft.source);
  const [filed, setFiled] = useState(false);

  if (draft.licenseId < 0) {
    return <p className="text-sm text-amber-700">This license was never linked to an on-chain license, so it cannot be reported.</p>;
  }

  return (
    <div className="space-y-3 rounded-lg border border-red-200 bg-red-50/50 p-4 dark:border-red-900 dark:bg-red-950/30">
      <h3 className="text-sm font-semibold">Draft leak report for license {draft.licenseId}</h3>
      <ul className="list-disc pl-5 text-xs text-stone-600 dark:text-stone-400">
        {draft.facts.map((f) => (
          <li key={f}>{f}</li>
        ))}
      </ul>
      <Field label={`Public note (${note.length}/500)`} hint={`Drafted by: ${draft.author}. Edit before filing.`}>
        <textarea className={inputCls} rows={3} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <Field label="Where it was found">
        <input className={inputCls} maxLength={280} value={source} onChange={(e) => setSource(e.target.value)} />
      </Field>
      <p className="text-xs text-stone-500">
        Filing reveals this license's salt and canary digests. The realm recomputes the commitment and rejects the report if they do not
        match. Evidence hash <Mono>{draft.evidenceHash}</Mono>
      </p>
      <Button
        disabled={!address || !!busy || filed}
        onClick={() =>
          run("Filing leak report", async () => {
            await callRealm(
              address!,
              "FileLeakReport",
              [draft.licenseId, reveal.salt, reveal.digests, draft.matched, draft.confidence, draft.evidenceHash, source, note],
              40_000_000,
            );
            setFiled(true);
          })
        }
      >
        {filed ? "Filed" : address ? "Sign and file report" : "Connect Adena to file"}
      </Button>
    </div>
  );
}
