import { realmLink } from "../config";
import { useStore } from "../store";
import { short } from "../util";
import { Icon } from "./Icon";

type Entry = { key: string; height: number; text: string; tone: "" | "purple" | "brown" | "red"; leak?: boolean; link: string };

/** Public audit trail, rebuilt from the realm's records (block heights are on-chain facts). */
export function ActivityPanel() {
  const { state } = useStore();
  const entries: Entry[] = [];
  if (state) {
    for (const d of state.datasets)
      entries.push({ key: `d${d.id}`, height: d.height, text: `Dataset #${d.id} filed by ${short(d.owner)}`, tone: "purple", link: realmLink(`dataset/${d.id}`) });
    for (const l of state.licenses) {
      const ds = realmLink(`dataset/${l.datasetId}`);
      entries.push({ key: `l${l.id}`, height: l.issuedHeight, text: `License #${l.id} issued to ${l.label} (${short(l.partner)})`, tone: "brown", link: ds });
      if (l.ackHeight) entries.push({ key: `a${l.id}`, height: l.ackHeight, text: `${l.label} signed for its copy under #${l.id}`, tone: "", link: ds });
    }
    for (const r of state.reports) {
      const lic = state.licenses[r.licenseId];
      const link = realmLink(`report/${r.id}`);
      entries.push({ key: `r${r.id}`, height: r.height, text: `Leak traced to ${lic?.label ?? "?"}, license #${r.licenseId}`, tone: "red", leak: true, link });
      if (r.respHeight) entries.push({ key: `p${r.id}`, height: r.respHeight, text: `${lic?.label ?? "Partner"} replied to report #${r.id}`, tone: "brown", link });
    }
  }
  entries.sort((a, b) => b.height - a.height);

  return (
    <aside className="log">
      <header className="sheet-head">
        <Icon name="seismo" size={22} />
        <h2>Evidence log</h2>
        <span className="exhibit">{String(entries.length).padStart(2, "0")}</span>
      </header>
      {entries.length === 0 ? (
        <div className="blank">No entries yet. Realm records land here as they are written.</div>
      ) : (
        <ul className="log-list">
          {entries.map((e) => (
            <li key={e.key} className={e.leak ? "leak" : ""}>
              <span className={`log-mark ${e.tone}`} />
              <div>
                <div className="log-text">{e.text}</div>
                <div className="log-meta">
                  BLK {e.height} ·{" "}
                  <a href={e.link} target="_blank" rel="noreferrer">
                    gnoweb <Icon name="external" size={11} />
                  </a>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
