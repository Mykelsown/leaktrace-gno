// "Confirm data leak from internet": searches public sources for a
// dataset's canaries. Canaries are the only search terms: they exist
// nowhere else, so a hit is strong proof, and real customer data is never
// sent to any search service.
//
// Honest limits: only public sources this service can reach are checked.
// The answer is "no match in the sources checked", never "not leaked".

import { readdirSync, readFileSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { parseCsv, type Table } from "./csv.js";
import { sha256Hex } from "./hash.js";
import { matchLeak, type ColumnMapper, type LicenseMatch } from "./matcher.js";
import { aiMode, planSearchesWithClaude, summarizeWithClaude } from "./llm.js";
import type { Vault, VaultDataset } from "./vault.js";
import { normalize } from "./normalize.js";
import { isCustomKey } from "./canary.js";

export type SourceStatus = { source: string; status: "checked" | "skipped" | "error"; detail: string; queries: number };

export type Candidate = { source: string; url: string; title: string; content?: string };

export type Evidence = {
  source: string;
  url: string;
  title: string;
  evidenceHash: string;
  match: LicenseMatch;
};

export type ScanResult = {
  datasetId: string;
  verdict: "match_found" | "no_match";
  checkedAt: string;
  terms: number;
  sources: SourceStatus[];
  evidence: Evidence[];
  inboxHits: { to: string; from: string; subject: string; licenseLabel: string; receivedAt: string }[];
  summary: string;
};

// Search sources --------------------------------------------------------

export interface SearchSource {
  name: string;
  available(): string | null; // null when ready, otherwise why it is skipped
  search(queries: string[]): Promise<Candidate[]>;
}

// GitHub code search (needs a token; GitHub requires auth for code search).
export const githubSource: SearchSource = {
  name: "GitHub code search",
  available: () => (process.env.GITHUB_TOKEN ? null : "set GITHUB_TOKEN to enable"),
  async search(queries) {
    const out: Candidate[] = [];
    for (const q of queries.slice(0, 8)) {
      const url = `https://api.github.com/search/code?per_page=5&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, {
        headers: {
          authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
          accept: "application/vnd.github.text-match+json",
          "user-agent": "leaktrace-scanner",
        },
      });
      if (res.status === 403 || res.status === 429) break; // rate limited: stop politely
      if (!res.ok) continue;
      const body = (await res.json()) as { items?: { html_url: string; path: string; repository: { full_name: string }; url: string }[] };
      for (const it of body.items ?? []) {
        if (out.some((c) => c.url === it.html_url)) continue;
        const raw = it.html_url.replace("github.com", "raw.githubusercontent.com").replace("/blob/", "/");
        out.push({ source: "github", url: it.html_url, title: `${it.repository.full_name}/${it.path}`, content: await fetchText(raw) });
      }
      await sleep(1500); // stay well under the search rate limit
    }
    return out;
  },
};

// A paste-site feed. For the demo this reads a local folder that stands in
// for a public paste feed (drop scraped pastes into data/paste-feed/).
export function pasteFeedSource(dir: string): SearchSource {
  return {
    name: "Paste feed (local mirror)",
    available: () => (existsSync(dir) ? null : `no feed folder at ${dir}`),
    async search(queries) {
      const needles = queries.map((q) => q.replace(/"/g, "").toLowerCase());
      const out: Candidate[] = [];
      for (const f of readdirSync(dir)) {
        const p = join(dir, f);
        if (!statSync(p).isFile()) continue;
        const content = readFileSync(p, "utf8");
        const lower = content.toLowerCase();
        if (needles.some((n) => lower.includes(n))) {
          out.push({ source: "paste", url: `paste-feed://${f}`, title: f, content });
        }
      }
      return out;
    },
  };
}

// General web search through Claude's web search tool. Only canary terms
// are sent.
export const webSource: SearchSource = {
  name: "Web search",
  available: () => (aiMode() === "claude" ? null : "set LEAKTRACE_AI=claude to enable"),
  async search(queries) {
    const { webSearchWithClaude } = await import("./websearch.js");
    return webSearchWithClaude(queries);
  },
};

// Scan ---------------------------------------------------------------------

export function canaryTerms(vault: Vault, ds: VaultDataset): { term: string; licenseId: string }[] {
  const out: { term: string; licenseId: string }[] = [];
  for (const lic of vault.licenses(ds.id)) {
    for (const c of lic.canaries) {
      for (const p of ds.profile) {
        if (p.kind === "email" || p.kind === "phone" || p.kind === "id" || isCustomKey(p)) {
          const v = c.values[p.name];
          if (v) out.push({ term: v, licenseId: lic.id });
        }
      }
    }
  }
  return out;
}

export async function scanInternet(
  vault: Vault,
  ds: VaultDataset,
  sources: SearchSource[],
  mapper: ColumnMapper,
): Promise<ScanResult> {
  const licenses = vault.licenses(ds.id);
  const terms = canaryTerms(vault, ds);

  // 1. plan the searches
  let queries = terms.map((t) => `"${t.term}"`);
  if (aiMode() === "claude" && terms.length) {
    try {
      const planned = await planSearchesWithClaude(ds.name, terms.map((t) => t.term));
      if (planned.length) queries = [...new Set(planned.map((p) => p.query))];
    } catch (err) {
      console.warn("search planning failed, using every canary term:", (err as Error).message);
    }
  }

  // 2. run each source
  const statuses: SourceStatus[] = [];
  const candidates: Candidate[] = [];
  for (const src of sources) {
    const why = src.available();
    if (why) {
      statuses.push({ source: src.name, status: "skipped", detail: why, queries: 0 });
      continue;
    }
    try {
      const found = await src.search(queries);
      candidates.push(...found);
      statuses.push({ source: src.name, status: "checked", detail: `${found.length} candidate pages`, queries: queries.length });
    } catch (err) {
      statuses.push({ source: src.name, status: "error", detail: (err as Error).message, queries: 0 });
    }
  }

  // 3. run the matcher on every candidate that has content
  const evidence: Evidence[] = [];
  const licCanaries = licenses.map((l) => ({ key: l.id, licenseId: l.chainLicenseId ?? -1, label: l.label, canaries: l.canaries }));
  for (const c of candidates) {
    if (!c.content) continue;
    const table = tableFromAnyText(c.content);
    if (!table) continue;
    const res = await matchLeak(table, ds.profile, licCanaries, mapper);
    if (res.best) {
      evidence.push({ source: c.source, url: c.url, title: c.title, evidenceHash: sha256Hex(c.content), match: res.best });
    }
  }

  // 4. canary inbox: mail sent to a canary address is a hit too
  const emailToLicense = new Map<string, string>();
  for (const l of licenses)
    for (const c of l.canaries)
      for (const p of ds.profile) if (p.kind === "email" && c.values[p.name]) emailToLicense.set(normalize("email", c.values[p.name]), l.label);
  const inboxHits = vault
    .inbox()
    .filter((m) => emailToLicense.has(normalize("email", m.to)))
    .map((m) => ({ ...m, licenseLabel: emailToLicense.get(normalize("email", m.to))! }));
  statuses.push({ source: "Canary inbox", status: "checked", detail: `${inboxHits.length} messages to canary addresses`, queries: 0 });

  const verdict = evidence.length || inboxHits.length ? "match_found" : "no_match";
  const result: ScanResult = {
    datasetId: ds.id,
    verdict,
    checkedAt: new Date().toISOString(),
    terms: terms.length,
    sources: statuses,
    evidence: evidence.sort((a, b) => b.match.confidence - a.match.confidence),
    inboxHits,
    summary: "",
  };
  result.summary = await summarizeScan(ds, result);
  return result;
}

function templateSummary(ds: VaultDataset, r: ScanResult): string {
  const checked = r.sources.filter((s) => s.status === "checked").map((s) => s.source);
  const skipped = r.sources.filter((s) => s.status !== "checked").map((s) => s.source);
  const where = `Checked: ${checked.join(", ") || "none"}.` + (skipped.length ? ` Not checked: ${skipped.join(", ")}.` : "");
  if (r.verdict === "no_match") {
    return `No match for "${ds.name}" in the sources checked. ${where} This covers public sources only; it does not prove the data was not leaked.`;
  }
  const top = r.evidence[0];
  const parts: string[] = [];
  if (top) {
    parts.push(
      `Match found: ${top.match.matched} of ${top.match.total} canaries from ${top.match.label}'s copy appear in ${top.title} (${top.source}), confidence ${top.match.confidence}%.`,
    );
  }
  if (r.inboxHits.length) {
    parts.push(`${r.inboxHits.length} email(s) arrived at canary addresses given only to ${[...new Set(r.inboxHits.map((h) => h.licenseLabel))].join(", ")}.`);
  }
  return `${parts.join(" ")} ${where}`;
}

async function summarizeScan(ds: VaultDataset, r: ScanResult): Promise<string> {
  const fallback = templateSummary(ds, r);
  if (aiMode() !== "claude") return fallback;
  try {
    const facts = JSON.stringify({
      dataset: ds.name,
      verdict: r.verdict,
      sources: r.sources,
      evidence: r.evidence.map((e) => ({ source: e.source, title: e.title, partner: e.match.label, matched: e.match.matched, total: e.match.total, confidence: e.match.confidence })),
      inboxHits: r.inboxHits.map((h) => ({ partner: h.licenseLabel, subject: h.subject })),
    });
    return await summarizeWithClaude(facts, "Summarise this leak scan in two or three sentences for the data owner. Name the sources that were checked and any that were skipped.");
  } catch {
    return fallback;
  }
}

// Pastes are often CSV, sometimes tab or pipe separated, sometimes a CSV
// pasted inside other text. Keep the lines that look tabular.
export function tableFromAnyText(text: string): Table | null {
  const lines = text.split(/\r?\n/).filter((l) => /[,;\t|]/.test(l) && l.split(/[,;\t|]/).length >= 3);
  if (lines.length < 1) return null;
  const t = parseCsv(lines.join("\n"));
  return t.header.length >= 3 ? t : null;
}

async function fetchText(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { headers: { "user-agent": "leaktrace-scanner" } });
    if (!res.ok) return undefined;
    const text = await res.text();
    return text.slice(0, 2_000_000);
  } catch {
    return undefined;
  }
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
