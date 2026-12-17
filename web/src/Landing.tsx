import { useEffect, useState } from "react";
import { chainState, type ChainState } from "./api";
import { config, realmLink } from "./config";
import { Icon, Mark, Print } from "./components/Icon";
import { networkName } from "./util";
import "./landing.css";

const NET = networkName(config.chainId);
const REPO = "https://github.com/Mykelsown/leaktrace-gno";
const SAMPLE = `${REPO}/blob/main/sample-data/demo-leak.csv`;

// The specimen sheet in the hero: one partner's copy, one planted row.
const ROWS = [
  ["AP-10482", "Chidinma Okafor", "chidinma.okafor@mail.ng", "0803 412 7781", "Ikeja"],
  ["AP-10483", "Tunde Bakare", "t.bakare@inbox.ng", "0812 905 3316", "Yaba"],
  ["AP-10487", "Ifeoma Nwosu", "ifeoma.nwosu@post.ng", "0706 218 4490", "Lekki"],
  ["AP-10491", "Emeka Obi", "emeka.obi@courier.ng", "0809 771 0254", "Surulere"],
  ["AP-10494", "Aisha Bello", "aisha.b@mail.ng", "0815 330 6672", "Ikoyi"],
  ["AP-10498", "Kunle Adeyemi", "kunle.adeyemi@inbox.ng", "0703 664 1908", "Ajah"],
];
const CANARY = 3;

const STEPS = [
  {
    no: "01",
    title: "File the dataset",
    fn: "RegisterDataset",
    body: "The owner records the sha256 of the clean master file on Gno.land. The rows themselves never touch the chain.",
  },
  {
    no: "02",
    title: "Seed every copy",
    fn: "IssueLicense",
    body: "Each partner gets a copy with a few fake records that look exactly like real customers. Only a salted commitment to them is written on-chain.",
  },
  {
    no: "03",
    title: "Partner signs for it",
    fn: "AcknowledgeCopy",
    body: "Only the partner's wallet can download its copy, by signing a one-time request bound to the file's hash. The owner's app never hands it out, and denying it later means denying their own signature.",
  },
  {
    no: "04",
    title: "Trace and prove",
    fn: "FileLeakReport",
    body: "When the file surfaces, the planted records name the copy. The owner reveals the salt, the realm recomputes the commitment, and only a match is accepted.",
  },
];

function useChain() {
  const [state, setState] = useState<ChainState | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    chainState().then(setState, () => setFailed(true));
  }, []);
  return { state, failed };
}

function Specimen() {
  return (
    <figure className="lp-specimen" aria-label="A partner copy with one planted canary row">
      <div className="lp-spec-head">
        <span>SPECIMEN · COPY ISSUED TO COURIER CO</span>
        <span>ILLUSTRATION</span>
      </div>
      <table>
        <thead>
          <tr>
            <th>id</th>
            <th>name</th>
            <th>email</th>
            <th>phone</th>
            <th>town</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r, i) => (
            <tr key={r[0]} className={i === CANARY ? "is-canary" : ""}>
              {r.map((c) => (
                <td key={c}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <figcaption>
        <span className="lp-spec-tag">Row 4 does not exist.</span> It was written for this copy alone. If it ever shows up
        in public, it can only have come from Courier Co.
      </figcaption>
      <span className="lp-spec-stamp">Canary</span>
    </figure>
  );
}

function Evidence() {
  const { state, failed } = useChain();
  const report = state?.reports.filter((r) => r.verified).sort((a, b) => b.confidence - a.confidence)[0];
  const lic = report ? state?.licenses[report.licenseId] : undefined;
  const ds = report ? state?.datasets[report.datasetId] : undefined;
  const count = (v: unknown[] | undefined, one: string, many: string) => (
    <>
      <dt>{v && v.length === 1 ? one : many}</dt>
      <dd>{v ? v.length : "--"}</dd>
    </>
  );

  return (
    <section className="lp-section lp-evidence" id="evidence">
      <div className="lp-label">Exhibit C · Read live from the realm</div>
      <h2>Not a mockup. These are on-chain records.</h2>
      <p className="lp-lede">
        The totals and the report below are fetched from {NET} as this page loads. Nothing here is stored by us.
      </p>
      <div className="lp-evidence-grid">
        <dl className="lp-counts" aria-label="Totals on the realm">
          <div>{count(state?.datasets, "dataset registered", "datasets registered")}</div>
          <div>{count(state?.licenses, "license issued", "licenses issued")}</div>
          <div className="is-alert">{count(state?.reports, "leak traced and proven", "leaks traced and proven")}</div>
        </dl>
        <article className="lp-report">
          {failed ? (
            <p className="lp-muted">The chain did not answer just now. The records are still public on gnoweb.</p>
          ) : !state ? (
            <p className="lp-muted">Reading the realm…</p>
          ) : !report ? (
            <p className="lp-muted">
              No leak report has been filed on {NET} yet. When one is, it appears here, read straight from the realm.
            </p>
          ) : (
            <>
              <header>
                <span>Leak report No.{String(report.id).padStart(3, "0")}</span>
                <span>Block {report.height}</span>
              </header>
              <div className="lp-report-name">
                Traced to <b>{lic?.label}</b>
              </div>
              <dl>
                <dt>Dataset</dt>
                <dd>{ds?.name}</dd>
                <dt>Evidence</dt>
                <dd>
                  {report.matched} of {report.total} canaries found
                </dd>
                <dt>Confidence</dt>
                <dd>{report.confidence}%</dd>
                <dt>Checked by</dt>
                <dd>the realm, against license No.{String(report.licenseId).padStart(3, "0")}</dd>
              </dl>
              {report.response && (
                <blockquote>
                  <span>{lic?.label} replied</span>
                  {report.response}
                </blockquote>
              )}
              <a href={realmLink(`report/${report.id}`)} target="_blank" rel="noreferrer">
                Open this report on gnoweb <Icon name="external" size={13} />
              </a>
              <span className="lp-report-stamp">Verified</span>
            </>
          )}
        </article>
      </div>
    </section>
  );
}

export default function Landing() {
  return (
    <div className="lp">
      <header className="lp-top">
        <a className="lp-brand" href="/">
          <Mark />
          <span>
            LEAK<b>TRACE</b>
          </span>
        </a>
        <nav>
          <a href="#how">How it works</a>
          <a href="#evidence">Live records</a>
          <a href="#gno">Why Gno.land</a>
          <a className="lp-btn lp-btn-sm" href="/app">
            Open the case file
          </a>
        </nav>
      </header>

      <section className="lp-hero">
        <div className="lp-hero-copy">
          <div className="lp-label">Case LT-01 · Data provenance on Gno.land</div>
          <h1>
            Five partners got the file.
            <br />
            One leaked it.
            <br />
            <span>Now you can prove which.</span>
          </h1>
          <p className="lp-lede">
            LeakTrace hides a few fake but realistic records in every copy of a dataset you share. When a copy turns up
            where it should not be, those records name the partner it was issued to, and a Gno.land realm checks the proof
            before it becomes a permanent public record.
          </p>
          <div className="lp-actions">
            <a className="lp-btn" href="/app">
              Open the case file
            </a>
            <a className="lp-btn lp-btn-ghost" href={SAMPLE} target="_blank" rel="noreferrer">
              Get the sample leak
            </a>
          </div>
          <p className="lp-note">Checking a file needs no wallet. Filing and signing use Adena on {NET}.</p>
        </div>
        <Specimen />
      </section>

      <section className="lp-problem">
        <p>
          Lenders, couriers, credit bureaus and AI vendors all receive the same customer list. When it appears for sale,
          every one of them says <q>not us</q>, and nobody can prove otherwise.
        </p>
        <ul aria-label="Five partners, one leak">
          {["Courier Co", "Credit Bureau", "Swift Logistics", "Loan Desk", "AI Vendor"].map((p, i) => (
            <li key={p} className={i === 0 ? "is-named" : ""}>
              <Print seed={p} size={44} />
              <span>{p}</span>
              <em>{i === 0 ? "Copy matched" : "Clear"}</em>
            </li>
          ))}
        </ul>
        <dl className="lp-stats" aria-label="The problem in numbers">
          <div>
            <dt>48%</dt>
            <dd>of breaches involved a third party, up from 30% a year earlier</dd>
            <a href="https://www.verizon.com/about/news/breach-industry-wide-dbir-finds" target="_blank" rel="noreferrer">Verizon DBIR 2026</a>
          </div>
          <div>
            <dt>69%</dt>
            <dd>of people hit in Kroll's cases were exposed through a third party</dd>
            <a href="https://www.kroll.com/en/newsroom/7-out-of-10-individuals-hit-by-data-breaches-via-third-party" target="_blank" rel="noreferrer">Kroll 2026</a>
          </div>
          <div>
            <dt>$4.44M</dt>
            <dd>average cost of a breach, and 241 days to find and contain it</dd>
            <a href="https://newsroom.ibm.com/2025-07-30-ibm-report-13-of-organizations-reported-breaches-of-ai-models-or-applications,-97-of-which-reported-lacking-proper-ai-access-controls" target="_blank" rel="noreferrer">IBM 2025</a>
          </div>
        </dl>
      </section>

      <section className="lp-section" id="how">
        <div className="lp-label">Exhibit A · Procedure</div>
        <h2>Four entries, one verdict.</h2>
        <ol className="lp-steps">
          {STEPS.map((s) => (
            <li key={s.no}>
              <span className="lp-step-no">{s.no}</span>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
              <code>{s.fn}()</code>
            </li>
          ))}
        </ol>
        <p className="lp-after">
          The accused partner gets one public reply, filed next to the report with <code>RespondToReport()</code>. Reports
          cannot be edited or deleted by anyone, including us.
        </p>
      </section>

      <Evidence />

      <section className="lp-section lp-split" id="gno">
        <div>
          <div className="lp-label">Exhibit B · Why Gno.land</div>
          <h2>The chain is the judge, not the app.</h2>
        </div>
        <div className="lp-reasons">
          <div>
            <h3>The proof is checked in Gno</h3>
            <p>
              The realm recomputes <code>sha256(salt:digests)</code> and compares it with the commitment stored when the
              license was issued. A report that does not match is refused.
            </p>
          </div>
          <div>
            <h3>gnoweb is the public record</h3>
            <p>
              Every dataset and report renders as a page anyone can read: a regulator, a journalist, or the accused
              partner. No wallet, no account, no app.
            </p>
          </div>
          <div>
            <h3>No admin key</h3>
            <p>
              Only the owner can file, only the named partner can reply, and nobody can remove a record. The rules are
              short enough to read in one sitting.
            </p>
          </div>
        </div>
      </section>

      <section className="lp-section lp-ai">
        <div className="lp-label">Exhibit D · The reading</div>
        <h2>Claude reads the mess. The realm decides.</h2>
        <div className="lp-ai-grid">
          <ul>
            <li>
              <b>Canaries that fit in.</b> Claude writes the planted rows in each dataset's own style, whether it holds loan
              applicants or a chef's recipes. Code checks every row before it is planted.
            </li>
            <li>
              <b>Messy files.</b> Leaked copies arrive with renamed columns, no header and reformatted phone numbers.
              Claude maps them back to the original schema before matching.
            </li>
            <li>
              <b>Real sweeps.</b> It searches the web and GitHub for the planted values only, then every hit is downloaded
              and checked again by the matcher.
            </li>
            <li>
              <b>Drafted, not filed.</b> Claude drafts the report note. The owner edits it and signs it. Nothing reaches
              the chain without a wallet signature.
            </li>
          </ul>
          <aside className="lp-never">
            <div className="lp-label">Never leaves the owner's vault</div>
            <p>
              The master file <span>Vault only</span>
            </p>
            <p>
              The canary records <span>Vault only</span>
            </p>
            <p>
              The salts <span>Vault only</span>
            </p>
            <p className="lp-muted">
              To write canaries, Claude sees column names and value shapes ("Egusi soup" becomes "Aaaaa aaaa"), not
              your rows. The finished canaries are kept here and never sent back.
            </p>
          </aside>
        </div>
      </section>

      <section className="lp-cta">
        <Print seed={config.pkgPath} size={260} className="lp-cta-print" />
        <div>
          <h2>Put a file on the bench.</h2>
          <p>
            Download the sample leak, open the Leak check tab and drop it in. You will see which partner it came from in a
            few seconds.
          </p>
          <div className="lp-actions">
            <a className="lp-btn" href="/app">
              Open the case file
            </a>
            <a className="lp-btn lp-btn-ghost" href={REPO} target="_blank" rel="noreferrer">
              Read the code
            </a>
          </div>
        </div>
      </section>

      <footer className="lp-foot">
        <span>
          Realm{" "}
          <a href={realmLink()} target="_blank" rel="noreferrer">
            {config.pkgPath}
          </a>
        </span>
        <span>Built for Gnome Tavern on Gno.land</span>
      </footer>
    </div>
  );
}
