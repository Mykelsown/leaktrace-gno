import type { TxState } from "../useTx";

const LINES = ["Signature requested in Adena", "Broadcast, waiting for block", "Confirmed on Gno.land"];

/** Transaction progress, printed like a typed receipt. */
export function TxStatus({ state }: { state: TxState }) {
  if (state.phase === "idle") return null;
  if (state.found) {
    return (
      <div className="receipt" aria-live="polite">
        <div className="receipt-title">{state.label ?? "Transaction"}</div>
        <div className="receipt-line done">
          <span>[x]</span>
          <span>{state.found}</span>
        </div>
      </div>
    );
  }
  return (
    <div className="receipt" aria-live="polite">
      <div className="receipt-title">{state.label ?? "Transaction"}</div>
      {LINES.map((text, i) => {
        let cls = "";
        let box = "[ ]";
        if (state.phase === "confirmed") {
          cls = "done";
          box = "[x]";
        } else if (state.phase === "failed" && i === 0) {
          cls = "fail";
          box = "[!]";
        } else if (state.phase === "wallet" && i <= 1) {
          cls = "active";
          box = "[>]";
        }
        return (
          <div key={text} className={`receipt-line ${cls}`}>
            <span>{box}</span>
            <span>
              {text} {cls === "active" && i === 1 && <span className="cursor" />}
            </span>
          </div>
        );
      })}
      {(state.hash || state.error) && (
        <div className="receipt-foot">
          {state.hash && (
            <div className="mono">
              TX {state.hash.slice(0, 10)}…{state.hash.slice(-6)}
              {state.height && <> · BLK {state.height}</>}
            </div>
          )}
          {state.error && <div className="err">{state.error}</div>}
        </div>
      )}
    </div>
  );
}
