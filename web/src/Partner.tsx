import { useState } from "react";
import { callRealm } from "./adena";
import { sha256File, type ChainLicense, type ChainReport } from "./api";
import { useApp } from "./App";
import { Badge, Button, Card, Empty, Field, inputCls, Meter, Mono } from "./ui";

export function PartnerTab() {
  const { address, state } = useApp();
  if (!address) return <Empty>Connect Adena with the partner's address to see your licenses.</Empty>;
  if (!state) return <Empty>Loading…</Empty>;
  const mine = state.licenses.filter((l) => l.partner === address);
  const reports = state.reports.filter((r) => state.licenses[r.licenseId]?.partner === address);
  return (
    <>
      <Card title="Reports naming you">
        {reports.length === 0 && <Empty>No leak reports name your licenses.</Empty>}
        {reports.map((r) => (
          <ReportReply key={r.id} r={r} />
        ))}
      </Card>
      <Card title="Your licenses">
        {mine.length === 0 && <Empty>No licenses issued to {address}.</Empty>}
        <ul className="divide-y divide-stone-100 dark:divide-stone-800">
          {mine.map((l) => (
            <Ack key={l.id} l={l} />
          ))}
        </ul>
      </Card>
    </>
  );
}

function Ack({ l }: { l: ChainLicense }) {
  const { address, state, run, busy } = useApp();
  const [hash, setHash] = useState<string | null>(null);
  return (
    <li className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          <strong>{state?.datasets[l.datasetId]?.name}</strong> · license {l.id} as {l.label}
        </span>
        <Badge tone={l.status === "active" ? "good" : "neutral"}>{l.status}</Badge>
      </div>
      <p className="text-xs text-stone-500">
        {l.ackHeight ? (
          <>
            You signed for copy <Mono>{l.copyHash}</Mono> at block {l.ackHeight} ({l.ackCount} receipt{l.ackCount > 1 ? "s" : ""}).
          </>
        ) : (
          "You have not signed for a copy yet."
        )}
      </p>
      {l.status === "active" && (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="The file you received" hint="It is hashed in your browser; the file never leaves it.">
            <input className={inputCls} type="file" onChange={async (e) => setHash(e.target.files?.[0] ? await sha256File(e.target.files[0]) : null)} />
          </Field>
          <Button
            disabled={!hash || !!busy}
            onClick={() => run("Signing receipt", async () => void (await callRealm(address!, "AcknowledgeCopy", [l.id, hash!])))}
          >
            Sign receipt
          </Button>
        </div>
      )}
    </li>
  );
}

function ReportReply({ r }: { r: ChainReport }) {
  const { address, state, run, busy } = useApp();
  const [text, setText] = useState("");
  return (
    <div className="space-y-2 border-b border-stone-100 py-3 last:border-0 dark:border-stone-800">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>
          Report {r.id} · {state?.datasets[r.datasetId]?.name} · {r.matched}/{r.total} canaries
        </span>
        <Meter value={r.confidence} />
      </div>
      {r.note && <p className="text-sm text-stone-600 dark:text-stone-400">{r.note}</p>}
      {r.response ? (
        <p className="text-sm italic">Your reply: {r.response}</p>
      ) : (
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-64 flex-1">
            <Field label={`Your one public reply (${text.length}/500)`}>
              <textarea className={inputCls} rows={2} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
            </Field>
          </div>
          <Button
            disabled={!text.trim() || !!busy}
            onClick={() => run("Posting reply", async () => void (await callRealm(address!, "RespondToReport", [r.id, text.trim()])))}
          >
            Post reply
          </Button>
        </div>
      )}
    </div>
  );
}
