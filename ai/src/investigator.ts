// Investigator: reads the realm, gathers the license, the partner's signed
// receipt and the matcher's evidence, and drafts the leak report text. The
// owner reviews and signs; nothing is filed automatically.

import type { ChainState } from "./gno.js";
import type { LicenseMatch } from "./matcher.js";
import { aiMode, summarizeWithClaude } from "./llm.js";

export type ReportDraft = {
  licenseId: number;
  matched: number;
  total: number;
  confidence: number;
  evidenceHash: string;
  source: string;
  note: string;
  facts: string[];
  author: "template" | "claude";
};

const MAX_NOTE = 500;
const MAX_SOURCE = 280;

export async function draftReport(opts: {
  state: ChainState | null;
  match: LicenseMatch;
  evidenceHash: string;
  source: string;
  rowsScanned: number;
  datasetName: string;
}): Promise<ReportDraft> {
  const { state, match } = opts;
  const lic = state?.licenses.find((l) => l.id === match.licenseId);
  const facts: string[] = [
    `${match.matched} of ${match.total} canaries issued to ${match.label} were found in a ${opts.rowsScanned}-row file.`,
    `Matcher confidence ${match.confidence}%.`,
  ];
  if (lic) {
    facts.push(`License ${lic.id} was issued to ${lic.partner} at block ${lic.issuedHeight}; status ${lic.status}.`);
    facts.push(
      lic.ackHeight > 0
        ? `The partner signed for their copy at block ${lic.ackHeight} (copy hash ${lic.copyHash.slice(0, 12)}...).`
        : "The partner has not signed a receipt for their copy.",
    );
    const prior = state!.reports.filter((r) => r.licenseId === lic.id).length;
    if (prior) facts.push(`${prior} earlier report(s) already name this license.`);
  } else {
    facts.push("The license was not found on-chain; check the network settings.");
  }

  const template =
    `${match.matched} of ${match.total} hidden records unique to ${match.label}'s copy of "${opts.datasetName}" ` +
    `were found in this file (confidence ${match.confidence}%).` +
    (lic && lic.ackHeight > 0 ? ` ${match.label} signed for that copy on-chain at block ${lic.ackHeight}.` : "");

  let note = template;
  let author: ReportDraft["author"] = "template";
  if (aiMode() === "claude") {
    try {
      note = await summarizeWithClaude(
        facts.map((f) => `- ${f}`).join("\n") + (opts.source ? `\n- Found at: ${opts.source}` : ""),
        `Draft the public note for an on-chain leak report, at most ${MAX_NOTE} characters, neutral tone, ` +
          "stating what was found and how it ties to the license. Do not accuse beyond the evidence.",
      );
      author = "claude";
    } catch {
      note = template;
    }
  }

  return {
    licenseId: match.licenseId,
    matched: match.matched,
    total: match.total,
    confidence: match.confidence,
    evidenceHash: opts.evidenceHash,
    source: opts.source.slice(0, MAX_SOURCE),
    note: note.replace(/\s+/g, " ").trim().slice(0, MAX_NOTE),
    facts,
    author,
  };
}
