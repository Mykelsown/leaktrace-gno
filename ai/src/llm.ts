// Claude-backed versions of the AI pieces. Mock-first: every caller has a
// heuristic implementation and only uses these when LEAKTRACE_AI=claude.
//
// What is sent to Claude:
//   - column mapping: the original schema (column names and kinds, no values)
//     and the header plus a few rows of the LEAKED file, which is already public
//   - search summaries and report drafts: hit metadata and on-chain facts
//   - canary design: column names, kinds, value shapes (letters and digits
//     masked: "Egusi soup" -> "Aaaaa aaaa"), number and date ranges, and the
//     values of low-cardinality columns (e.g. a state or category list).
//     Real rows are sent only if the owner opts in with CANARY_STYLE_ROWS.
// Canary values written by Claude stay in the vault; they are not sent back.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { ColumnMapper, ColumnMapping } from "./matcher.js";
import { KEY_KINDS, type ColumnProfile } from "./canary.js";
import type { Table } from "./csv.js";

export const MODEL = process.env.LEAKTRACE_MODEL || "claude-opus-5-5";

// Daily limit on Claude calls, so the API credit lasts through judging.
// Over the limit, each caller falls back to its rules-based version.
// LEAKTRACE_DAILY_LIMIT unset or 0 means no limit. The count resets at
// midnight UTC and when the service restarts.
let limitDay = "";
let usedToday = 0;
export function useBudget(units = 1): void {
  const limit = Number(process.env.LEAKTRACE_DAILY_LIMIT || 0);
  if (!limit) return;
  const today = new Date().toISOString().slice(0, 10);
  if (today !== limitDay) {
    limitDay = today;
    usedToday = 0;
  }
  if (usedToday + units > limit) throw new Error("daily AI limit reached");
  usedToday += units;
}

let client: Anthropic | null = null;
function claude(): Anthropic {
  client ??= new Anthropic();
  return client;
}

export function aiMode(): "claude" | "mock" {
  return process.env.LEAKTRACE_AI === "claude" ? "claude" : "mock";
}

// One JSON-returning call. Uses structured outputs so the reply always
// matches the schema, and server-side fallbacks so a refusal on the main
// model is retried on a fallback model instead of failing the request.
async function askJson<T extends z.ZodTypeAny>(system: string, user: string, schema: T): Promise<z.infer<T>> {
  useBudget(1);
  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    output_config: { effort: "low", format: { type: "json_schema", schema: z.toJSONSchema(schema) as Record<string, unknown> } },
    system,
    messages: [{ role: "user", content: user }],
  });
  if (res.stop_reason === "refusal") throw new Error("model declined the request");
  if (res.stop_reason === "max_tokens") throw new Error("model reply was cut off");
  const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
  return schema.parse(JSON.parse(text));
}

// Column mapper -----------------------------------------------------------

const MappingSchema = z.object({
  mappings: z.array(z.object({ leaked: z.string(), original: z.string().nullable() })),
});

export const claudeMapper: ColumnMapper = {
  name: "claude",
  async map(original: ColumnProfile[], leaked: Table): Promise<ColumnMapping> {
    const schema = original.map((p) => `- ${p.name} (${p.kind})`).join("\n");
    const sample = [leaked.header, ...leaked.rows.slice(0, 6)].map((r) => r.join(" | ")).join("\n");
    const out = await askJson(
      "You map the columns of a leaked spreadsheet back to the original schema it was copied from. " +
        "Columns may be renamed, translated, abbreviated or reordered, and the header may be missing (column_1, column_2...). " +
        "Judge by the values as much as by the names. Map each leaked column to at most one original column, " +
        "and use null when nothing fits. Never map two leaked columns to the same original column.",
      `Original schema:\n${schema}\n\nLeaked file (header and first rows):\n${sample}\n\n` +
        `Return one entry per leaked column, using these exact leaked names: ${JSON.stringify(leaked.header)}`,
      MappingSchema,
    );
    const valid = new Set(original.map((p) => p.name));
    const mapping: ColumnMapping = {};
    const used = new Set<string>();
    for (const h of leaked.header) mapping[h] = null;
    for (const m of out.mappings) {
      if (!(m.leaked in mapping) || !m.original || !valid.has(m.original) || used.has(m.original)) continue;
      mapping[m.leaked] = m.original;
      used.add(m.original);
    }
    return mapping;
  },
};

// Search planning and summaries ---------------------------------------------

const PlanSchema = z.object({
  queries: z.array(z.object({ source: z.enum(["web", "github", "paste"]), query: z.string() })),
});

export async function planSearchesWithClaude(datasetName: string, terms: string[]): Promise<{ source: string; query: string }[]> {
  const out = await askJson(
    "You plan searches for leaked copies of a dataset. You get canary search terms: fake emails, phone numbers and ids " +
      "planted in each partner's copy. They exist nowhere else, so an exact match is strong proof. " +
      "Write precise exact-match queries (quoted terms), at most 12 in total, spread across the sources web, github and paste. " +
      "Prefer the most distinctive terms (emails and ids over names).",
    `Dataset: ${datasetName}\nCanary terms:\n${terms.map((t) => `- ${t}`).join("\n")}`,
    PlanSchema,
  );
  return out.queries.slice(0, 12);
}

const SummarySchema = z.object({ summary: z.string() });

export async function summarizeWithClaude(context: string, instruction: string): Promise<string> {
  const out = await askJson(
    "You write short, factual summaries for a data-leak tracing tool. Plain language, no hype. " +
      "Only state what the evidence shows. Never say data was not leaked; say what was and was not found in the sources checked.",
    `${instruction}\n\n${context}`,
    SummarySchema,
  );
  return out.summary.trim();
}

// Canary design ---------------------------------------------------------------

// "Egusi soup" -> "Aaaaa aaaa", "LA-00412" -> "AA-99999": the shape of a value
// without the value.
export function shapeOf(v: string): string {
  return v.replace(/\p{Lu}/gu, "A").replace(/\p{Ll}/gu, "a").replace(/\d/g, "9").slice(0, 60);
}

function describeColumns(t: Table, profile: ColumnProfile[]): string {
  return profile
    .map((p) => {
      const ci = t.header.indexOf(p.name);
      const vals = t.rows.map((r) => (r[ci] ?? "").trim()).filter(Boolean);
      const bits = [`kind ${p.kind}`, `${Math.round((p.distinct ?? 0) * 100)}% distinct`];
      // listed values only for real categories (few distinct values); for
      // everything else, shapes only
      if (p.categories.length && p.categories.length <= 12 && (p.distinct ?? 1) <= 0.5) bits.push(`values: ${p.categories.map((c) => JSON.stringify(c)).join(", ")}`);
      else bits.push(`shapes: ${[...new Set(vals.map(shapeOf))].slice(0, 5).map((s) => JSON.stringify(s)).join(", ")}`);
      if (p.kind === "number" && p.min !== undefined) bits.push(`range ${p.min} to ${p.max}, ${p.decimals ?? 0} decimals`);
      if (p.kind === "date" && p.minDate !== undefined)
        bits.push(`from ${new Date(p.minDate).toISOString().slice(0, 10)} to ${new Date(p.maxDate!).toISOString().slice(0, 10)}`);
      if (p.kind === "id" && p.idPrefix !== undefined) bits.push(`format ${p.idPrefix}${"9".repeat(p.idDigits ?? 6)}`);
      if (p.kind === "email" && p.emailDomain) bits.push(`domain ${p.emailDomain}`);
      return `- ${p.name}: ${bits.join("; ")}`;
    })
    .join("\n");
}

function styleRows(t: Table): string {
  const n = Math.min(10, Math.max(0, Number(process.env.CANARY_STYLE_ROWS ?? 0) || 0));
  if (!n) return "";
  const rows = [t.header, ...t.rows.slice(0, n)].map((r) => r.join(" | ")).join("\n");
  return `\n\nExample rows, shared by the owner for style only. Do not copy any value from them:\n${rows}`;
}

const DesignSchema = z.object({
  dataset: z.string(),
  columns: z.array(z.object({ name: z.string(), style: z.string(), fingerprint: z.boolean() })),
});

// Runs once when a dataset is filed. Claude reads the schema and value
// shapes, writes a style note per column, and picks the fingerprint columns:
// the ones where an invented value would be unique and still look real.
export async function designCanariesWithClaude(datasetName: string, t: Table, profile: ColumnProfile[]): Promise<ColumnProfile[]> {
  const out = await askJson(
    "You design canary records: fake rows planted in a copy of a dataset so a leaked copy can be traced. " +
      "A canary must be indistinguishable from the real rows, or a leaker will spot and delete it. " +
      "For each column write a short style note a writer could follow to invent a convincing new value " +
      "(language, region, naming habits, casing, length, units, typical patterns). " +
      "Then choose the fingerprint columns: columns where each row has its own value, so an invented value is unique " +
      "and a match on it proves the copy. Good fingerprints: ids, emails, phone numbers, personal names, titles, " +
      "product or dish names, addresses, free-text descriptions. Never pick category columns (few distinct values), " +
      "numbers, dates, or yes/no flags. Pick at least one column whenever any column qualifies.",
    `Dataset name: ${datasetName}\nRows: ${t.rows.length}\nColumns:\n${describeColumns(t, profile)}${styleRows(t)}`,
    DesignSchema,
  );
  const byName = new Map(out.columns.map((c) => [c.name, c]));
  // Extra fingerprint columns are only needed when the data has no id, email
  // or phone. Datasets that have one keep the usual fingerprint.
  const hasStrongKey = profile.some((p) => p.kind === "id" || p.kind === "email" || p.kind === "phone");
  return profile.map((p) => {
    const c = byName.get(p.name);
    if (!c) return p;
    const next: ColumnProfile = { ...p, note: c.style.slice(0, 300) };
    // Claude may add fingerprint columns, but only text-like, mostly-distinct
    // ones. The usual id/name/email/phone columns always stay fingerprints.
    const eligible = (p.kind === "text" || p.kind === "city") && (p.distinct ?? 0) >= 0.6;
    if (c.fingerprint && eligible && !hasStrongKey) next.key = true;
    return next;
  });
}

const RowsSchema = z.object({
  rows: z.array(z.object({ cells: z.array(z.object({ column: z.string(), value: z.string() })) })),
});

// Runs once per license: Claude writes candidate canary rows in the dataset's
// style. The caller checks every row (acceptCanaryRows) before using it.
export async function writeCanaryRowsWithClaude(
  datasetName: string,
  t: Table,
  profile: ColumnProfile[],
  count: number,
): Promise<Record<string, string>[]> {
  const notes = profile
    .map((p) => `- ${p.name}${KEY_KINDS.includes(p.kind) || p.key ? " (fingerprint: must be new and unique)" : ""}: ${p.note ?? p.kind}`)
    .join("\n");
  const out = await askJson(
    "You write canary records: fake rows that will be hidden among a dataset's real rows. " +
      "Each row must look exactly like a real row of this dataset, follow every column's style note and format, " +
      "and be internally consistent (an email should fit the person's name, a city should fit its state, and so on). " +
      "Fingerprint values must be newly invented: never a famous or real well-known entry, never reused across rows. " +
      "When a fingerprint column names real-world things (dishes, products, titles, places), do not use a name that already exists: " +
      "make a believable new one, for example a variant, a house or family name, or an uncommon combination of familiar words. " +
      "Values for the other columns should be typical for the dataset; reusing listed category values is fine. " +
      "Do not make the rows stand out: no jokes, no placeholder text, no 'test' or 'example' wording unless the column's own values use it.",
    `Dataset: ${datasetName}\nColumns and formats:\n${describeColumns(t, profile)}\n\nStyle notes:\n${notes}${styleRows(t)}\n\n` +
      `Write ${count} rows. Use these exact column names: ${JSON.stringify(t.header)}`,
    RowsSchema,
  );
  return out.rows.map((r) => Object.fromEntries(r.cells.map((c) => [c.column, c.value])));
}
