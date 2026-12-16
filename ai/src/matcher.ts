// Leak matcher: finds each partner's canaries in a leaked file even after
// columns were renamed or reordered, the header was dropped, values were
// reformatted, or rows were sampled and shuffled.

import { detectKind, normalize, type FieldKind } from "./normalize.js";
import type { Table } from "./csv.js";
import { isKey, isCustomKey, type ColumnProfile, type Canary } from "./canary.js";

export type ColumnMapping = Record<string, string | null>; // leaked column -> original column

export interface ColumnMapper {
  name: string;
  map(original: ColumnProfile[], leaked: Table): Promise<ColumnMapping>;
}

export type LicenseCanaries = {
  key?: string; // caller's own id for the license (the vault id)
  licenseId: number;
  label: string;
  canaries: Canary[];
};

export type CanaryHit = {
  digest: string;
  row: number; // 1-based row in the leaked file (after any header)
  fields: string[]; // original columns that matched
  strength: number; // 0..1
};

export type LicenseMatch = {
  key?: string;
  licenseId: number;
  label: string;
  matched: number;
  total: number;
  confidence: number;
  hits: CanaryHit[];
};

export type MatchResult = {
  mapper: string;
  headerless: boolean;
  mapping: ColumnMapping;
  rowsScanned: number;
  best: LicenseMatch | null;
  licenses: LicenseMatch[];
};

const WEIGHT: Partial<Record<FieldKind, number>> = { email: 1, phone: 0.9, id: 0.8, name: 0.5 };
// An invented fingerprint value in a custom column (a made-up dish name, a
// product title) is as specific as an id.
const CUSTOM_WEIGHT = 0.8;

// A header row is "real" unless its cells look like data (emails, phones,
// long numbers). Leakers often strip headers.
export function looksHeaderless(t: Table): boolean {
  const cells = t.header;
  const dataLike = cells.filter((c) => /@|^\+?\d[\d\s-]{6,}$|^[A-Z]{1,4}-\d{3,}$/i.test(c.trim())).length;
  return dataLike >= 1;
}

export function asHeaderless(t: Table): Table {
  return { header: t.header.map((_, i) => `column_${i + 1}`), rows: [t.header, ...t.rows] };
}

const SYNONYMS: [RegExp, string][] = [
  [/e-?mail|mail_?addr/, "email"],
  [/phone|mobile|msisdn|tel|gsm/, "phone"],
  [/full_?name|customer_?name|^name$|client_?name|applicant_?name/, "name"],
  [/city|town|location/, "city"],
];

function canon(h: string): string {
  const l = h.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  for (const [re, c] of SYNONYMS) if (re.test(l)) return c;
  return l;
}

function tokens(h: string): Set<string> {
  return new Set(h.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
}

// Heuristic mapper: value kinds first, header similarity second.
export const heuristicMapper: ColumnMapper = {
  name: "heuristic",
  async map(original, leaked) {
    const mapping: ColumnMapping = {};
    const taken = new Set<string>();
    const leakedKinds = leaked.header.map((h, i) => detectKind(h, leaked.rows.map((r) => r[i] ?? "")));
    const scored: { li: number; orig: string; score: number }[] = [];
    leaked.header.forEach((h, li) => {
      for (const o of original) {
        let score = 0;
        if (o.kind === leakedKinds[li]) score += 2;
        if (canon(o.name) === canon(h)) score += 3;
        const a = tokens(o.name);
        const b = tokens(h);
        const overlap = [...a].filter((x) => b.has(x)).length;
        score += overlap / Math.max(1, Math.max(a.size, b.size));
        if (score >= 2) scored.push({ li, orig: o.name, score });
      }
    });
    scored.sort((x, y) => y.score - x.score);
    for (const s of scored) {
      const h = leaked.header[s.li];
      if (h in mapping || taken.has(s.orig)) continue;
      mapping[h] = s.orig;
      taken.add(s.orig);
    }
    for (const h of leaked.header) if (!(h in mapping)) mapping[h] = null;
    return mapping;
  },
};

export async function matchLeak(
  leakedRaw: Table,
  original: ColumnProfile[],
  licenses: LicenseCanaries[],
  mapper: ColumnMapper = heuristicMapper,
): Promise<MatchResult> {
  const headerless = looksHeaderless(leakedRaw);
  const leaked = headerless ? asHeaderless(leakedRaw) : leakedRaw;

  let mapping: ColumnMapping;
  let mapperName = mapper.name;
  try {
    mapping = await mapper.map(original, leaked);
  } catch (err) {
    console.warn(`column mapper "${mapper.name}" failed, using heuristic:`, (err as Error).message);
    mapping = await heuristicMapper.map(original, leaked);
    mapperName = "heuristic (fallback)";
  }

  const kindOf = new Map(original.map((p) => [p.name, p.kind]));
  const keyCols = new Set(original.filter(isKey).map((p) => p.name));
  const custom = new Set(original.filter(isCustomKey).map((p) => p.name));
  const weight = (col: string) => (custom.has(col) ? CUSTOM_WEIGHT : (WEIGHT[kindOf.get(col)!] ?? 0));
  // index: original column -> normalised value -> leaked row numbers
  const index = new Map<string, Map<string, number[]>>();
  leaked.header.forEach((h, ci) => {
    const orig = mapping[h];
    if (!orig) return;
    const kind = kindOf.get(orig);
    if (!kind || !keyCols.has(orig) || custom.has(orig)) return;
    const m = index.get(orig) ?? new Map<string, number[]>();
    leaked.rows.forEach((r, ri) => {
      const v = normalize(kind, r[ci] ?? "");
      if (!v) return;
      const list = m.get(v) ?? [];
      list.push(ri);
      m.set(v, list);
    });
    index.set(orig, m);
  });

  // Custom fingerprint columns are free text, so their column is the hardest
  // to map. Look for their values in every cell instead.
  if (custom.size) {
    const anywhere = new Map<string, number[]>();
    leaked.rows.forEach((r, ri) =>
      r.forEach((cell) => {
        const v = normalize("text", cell ?? "");
        if (v) anywhere.set(v, [...(anywhere.get(v) ?? []), ri]);
      }),
    );
    for (const col of custom) index.set(col, anywhere);
  }

  // A custom fingerprint (a dish or product name) may exist in the real
  // world, so a hit on it only counts when at least 2 other cells of that
  // leaked row also match the canary row. "45 min" still matches 45.
  const cellsOf = (ri: number) => {
    const set = new Set<string>();
    for (const cell of leaked.rows[ri] ?? []) {
      const t = normalize("text", cell ?? "");
      if (t) set.add(t);
      const n = (cell ?? "").replace(/[^\d.]/g, "");
      if (n) set.add("#" + n);
    }
    return set;
  };
  const corroborated = (c: Canary, ri: number) => {
    const cells = cellsOf(ri);
    let n = 0;
    for (const p of original) {
      if (isKey(p)) continue;
      const v = c.values[p.name] ?? "";
      if (!v) continue;
      if (p.kind === "number" ? cells.has("#" + v.replace(/[^\d.]/g, "")) : cells.has(normalize("text", v))) n++;
    }
    return n >= 2;
  };

  const results: LicenseMatch[] = licenses.map((lic) => {
    const hits: CanaryHit[] = [];
    for (const c of lic.canaries) {
      // which leaked rows share key fields with this canary?
      const perRow = new Map<number, string[]>();
      for (const [col, byValue] of index) {
        const kind = custom.has(col) ? "text" : kindOf.get(col)!;
        const v = normalize(kind, c.values[col] ?? "");
        for (const ri of byValue.get(v) ?? []) {
          if (custom.has(col) && !corroborated(c, ri)) continue;
          perRow.set(ri, [...(perRow.get(ri) ?? []), col]);
        }
      }
      let best: CanaryHit | null = null;
      for (const [ri, cols] of perRow) {
        const strong = cols.some((col) => custom.has(col) || ["email", "phone", "id"].includes(kindOf.get(col)!));
        if (!strong && cols.length < 2) continue; // a name alone is not enough
        const strength = Math.min(1, cols.reduce((s, col) => s + weight(col), 0));
        if (!best || strength > best.strength) best = { digest: c.digest, row: ri + 1, fields: cols, strength };
      }
      if (best) hits.push(best);
    }
    const evidence = hits.reduce((s, h) => s + h.strength, 0);
    const confidence = hits.length ? Math.min(99, Math.round(100 * (1 - Math.pow(0.3, evidence)))) : 0;
    return { key: lic.key, licenseId: lic.licenseId, label: lic.label, matched: hits.length, total: lic.canaries.length, confidence, hits };
  });

  // If several licenses match, the file mixes copies (or partners colluded).
  // Lower each one's confidence a little so the owner looks closer.
  const matchedCount = results.filter((r) => r.matched > 0).length;
  if (matchedCount > 1) for (const r of results) r.confidence = Math.max(0, r.confidence - 10);

  results.sort((a, b) => b.confidence - a.confidence || b.matched - a.matched);
  return {
    mapper: mapperName,
    headerless,
    mapping,
    rowsScanned: leaked.rows.length,
    best: results[0]?.matched ? results[0] : null,
    licenses: results,
  };
}
