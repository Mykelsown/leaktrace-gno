// Web search through Claude's server-side web search tool. Claude runs the
// exact-match canary queries and reports pages that contain a term; this
// service then downloads each page itself and runs the matcher on it, so
// the verdict never rests on the model's word alone.

import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { MODEL, useBudget } from "./llm.js";
import type { Candidate } from "./search.js";

const PagesSchema = z.object({
  pages: z.array(z.object({ url: z.string(), title: z.string(), term: z.string() })),
});

export async function webSearchWithClaude(queries: string[]): Promise<Candidate[]> {
  // One scan counts as 10 calls against the daily limit.
  useBudget(10);
  const client = new Anthropic();
  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: "user",
      content:
        "Search the public web for pages that contain any of these exact terms. They are unique fake records " +
        "planted in a private dataset, so a page that contains one likely hosts a leaked copy.\n\n" +
        queries.map((q) => `- ${q}`).join("\n") +
        "\n\nReport only pages whose content contains one of the terms exactly. If none do, return an empty list.",
    },
  ];
  // At most 2 turns of 3 searches each: 6 searches per scan.
  for (let turn = 0; turn < 2; turn++) {
    const res = await client.beta.messages.create({
      model: MODEL,
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      tools: [{ type: "web_search_20260318", name: "web_search", max_uses: 3 }],
      output_config: { effort: "low", format: { type: "json_schema", schema: z.toJSONSchema(PagesSchema) as Record<string, unknown> } },
      messages,
    });
    if (res.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: res.content });
      continue;
    }
    if (res.stop_reason === "refusal") throw new Error("web search declined");
    const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    const pages = PagesSchema.parse(JSON.parse(text)).pages;
    const out: Candidate[] = [];
    for (const p of pages.slice(0, 10)) {
      if (!/^https?:\/\//.test(p.url)) continue;
      out.push({ source: "web", url: p.url, title: p.title, content: await download(p.url) });
    }
    return out;
  }
  return [];
}

async function download(url: string): Promise<string | undefined> {
  try {
    const res = await fetch(url, { headers: { "user-agent": "leaktrace-scanner" }, signal: AbortSignal.timeout(15000) });
    if (!res.ok) return undefined;
    const text = await res.text();
    return text.slice(0, 2_000_000);
  } catch {
    return undefined;
  }
}
