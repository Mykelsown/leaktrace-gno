import { useState } from "react";
import { connect } from "./adena";
import { config, realmLink } from "./config";
import { ActivityPanel } from "./components/ActivityPanel";
import { Icon, type IconName, Mark, Print } from "./components/Icon";
import { LeakPanel } from "./components/LeakPanel";
import { OwnerPanel } from "./components/OwnerPanel";
import { PartnerPanel } from "./components/PartnerPanel";
import { Note } from "./components/Sheet";
import { StoreContext, useStore, useStoreValue } from "./store";
import { friendlyError } from "./useTx";
import { networkName, short } from "./util";

type Tab = "owner" | "partner" | "leak";
const TABS: { key: Tab; no: string; label: string; icon: IconName }[] = [
  { key: "owner", no: "A", label: "Data owner", icon: "cabinet" },
  { key: "partner", no: "B", label: "Partner", icon: "key" },
  { key: "leak", no: "C", label: "Leak check", icon: "magnifier" },
];

const realmOwner = config.pkgPath.split("/")[2] ?? "";
const NET = networkName(config.chainId);

function Totals() {
  const { state } = useStore();
  const n = (v?: unknown[]) => (v ? String(v.length).padStart(2, "0") : "--");
  return (
    <aside className="totals">
      <div className="totals-head">Case totals, live from chain</div>
      <div className="total">
        <span className="total-label">Datasets filed</span>
        <span className="total-value">{n(state?.datasets)}</span>
      </div>
      <div className="total">
        <span className="total-label">Licenses issued</span>
        <span className="total-value">{n(state?.licenses)}</span>
      </div>
      <div className={`total ${state?.reports.length ? "alert" : ""}`}>
        <span className="total-label">Leaks traced</span>
        <span className="total-value">{n(state?.reports)}</span>
      </div>
    </aside>
  );
}

export default function App() {
  const store = useStoreValue();
  const [tab, setTab] = useState<Tab>("leak");
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const hasAdena = typeof window !== "undefined" && !!window.adena;

  async function onConnect() {
    setConnecting(true);
    setConnectError(null);
    try {
      store.setAddress(await connect());
    } catch (e) {
      setConnectError(friendlyError(e));
    } finally {
      setConnecting(false);
    }
  }

  if (!store.state && !store.chainError)
    return (
      <div className="center">
        <Mark />
        <span className="typed">Opening case file…</span>
      </div>
    );
  if (!store.state)
    return (
      <div className="center">
        <Icon name="alert" size={30} />
        <div>
          Cannot read the LeakTrace realm on {NET}.
          <div className="typed muted small-text">{store.chainError}</div>
        </div>
      </div>
    );

  return (
    <StoreContext.Provider value={store}>
      <header className="masthead">
        <a className="brand" href="/" style={{ textDecoration: "none", color: "inherit" }}>
          <Mark />
          <div>
            <div className="brand-name">
              LEAK<span>TRACE</span>
            </div>
            <div className="brand-sub">Data provenance ledger · {NET}</div>
          </div>
        </a>
        <div className="wallet">
          {store.address ? (
            <>
              <span className="wallet-id">
                <span className="live" />
                {short(store.address)}
                <span className="net">{NET}</span>
              </span>
              <button className="plain small" onClick={() => store.setAddress(null)}>
                Disconnect
              </button>
            </>
          ) : (
            <button onClick={onConnect} disabled={!hasAdena || connecting}>
              <Icon name="wallet" size={18} />
              {!hasAdena ? "Adena not found" : connecting ? "Connecting…" : "Connect Adena"}
            </button>
          )}
        </div>
      </header>

      {connectError && (
        <div className="banner">
          <Note kind="error">{connectError}</Note>
        </div>
      )}
      {!hasAdena && (
        <div className="banner">
          <Note kind="warn">
            Reading works without a wallet. To file, license or reply, install{" "}
            <a href="https://adena.app" target="_blank" rel="noreferrer">
              Adena
            </a>{" "}
            and reload.
          </Note>
        </div>
      )}
      {!store.health && (
        <div className="banner">
          <Note kind="warn">The owner's AI service is not answering yet (it may be waking up). Ledger data still loads from the chain.</Note>
        </div>
      )}

      <section className="cover">
        <Print seed={config.pkgPath} size={300} className="cover-print" />
        <div className="cover-main">
          <div className="cover-meta">
            <span>
              File <b>LT-{realmOwner.slice(2, 8).toUpperCase()}</b>
            </span>
            <span>
              Network <b>{NET}</b>
            </span>
            <span>
              Classification <b>Confidential</b>
            </span>
          </div>
          <h1>
            Every copy is unique.
            <br />
            Every leak has <span className="hit">a name.</span>
          </h1>
          <p>
            Share a dataset with partners, each copy seeded with{" "}
            <span className="redact d1">hidden canary records</span> unique to that partner. Only a commitment is{" "}
            <span className="redact d2">written on Gno.land</span>, and when a copy leaks, its canaries point straight back to{" "}
            <span className="redact d3">its source</span>.
          </p>
        </div>
        <Totals />
      </section>

      <div className="desk">
        <div>
          <nav className="folder-tabs" role="tablist">
            {TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                className={tab === t.key ? "folder-tab active" : "folder-tab"}
                onClick={() => setTab(t.key)}
              >
                <span className="tab-no">{t.no}</span>
                <Icon name={t.icon} size={17} />
                {t.label}
              </button>
            ))}
          </nav>
          <div className="folder">
            <div className="folder-body" key={tab}>
              {!store.address && tab !== "leak" && (
                <div style={{ marginBottom: 14 }}>
                  <Note kind="warn">Connect Adena to file datasets, issue licenses, sign receipts and reply to reports.</Note>
                </div>
              )}
              {tab === "owner" && <OwnerPanel />}
              {tab === "partner" && <PartnerPanel />}
              {tab === "leak" && <LeakPanel />}
            </div>
          </div>
        </div>
        <ActivityPanel />
      </div>

      <footer>
        <span>
          Realm{" "}
          <a href={realmLink()} target="_blank" rel="noreferrer">
            {config.pkgPath}
          </a>
        </span>
        <span>
          {NET} · chain {config.chainId} · AI {store.health ? store.health.ai : "offline"}
        </span>
      </footer>
    </StoreContext.Provider>
  );
}
