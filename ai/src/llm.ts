// Claude-backed versions of the AI pieces. Mock-first: every caller has a
// heuristic implementation and only uses these when LEAKTRACE_AI=claude.
//
// What is sent to Claude:
//   - column mapping: the original schema (column names and kinds, no values)
//     and the header plus a few rows of the LEAKED file, which is already public
//   - search summaries and report drafts: hit metadata and on-chain facts
// Real customer rows and canary values are never sent.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import type { ColumnMapper, ColumnMapping } from "./matcher.js";
import type { ColumnProfile } from "./canary.js";
import type { Table } from "./csv.js";

export const MODEL = process.env.LEAKTRACE_MODEL || "claude-opus-5-5";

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
