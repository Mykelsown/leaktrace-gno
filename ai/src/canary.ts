// Canary generator: fake rows that look like the dataset's real rows.
// Each partner gets a different set. Only the columns' shapes are used
// (formats, ranges, categories); real customer data never leaves the
// machine for this step.

import { detectKind, normalize, type FieldKind } from "./normalize.js";
import { sha256Hex } from "./hash.js";
import type { Table } from "./csv.js";

export type ColumnProfile = {
  name: string;
  kind: FieldKind;
  categories: string[]; // distinct values, for low-cardinality text columns
  min?: number;
  max?: number;
  decimals?: number;
  idPrefix?: string;
  idDigits?: number;
  phoneStyle?: "local" | "intl" | "intl-plus";
  emailStyle?: "dot" | "initial";
  emailDomain?: string;
  dateStyle?: "date" | "datetime";
  minDate?: number;
  maxDate?: number;
  // Fingerprint column outside the usual id/name/email/phone, e.g. a dish
  // name in a recipe table. Canary values in it are invented and unique.
  key?: boolean;
  // Style guide for this column, written by Claude when the dataset is filed.
  note?: string;
  distinct?: number; // share of rows with a distinct value, 0..1
};

// Columns whose values identify a row. A canary's digest and the matcher use
// only these.
export const KEY_KINDS: FieldKind[] = ["id", "name", "email", "phone"];
export const isKey = (p: ColumnProfile) => p.key === true || KEY_KINDS.includes(p.kind);
export const isCustomKey = (p: ColumnProfile) => p.key === true && !KEY_KINDS.includes(p.kind);

export type Canary = {
  values: Record<string, string>; // column name -> value as written in the copy
  digest: string; // sha256 of the canary's identifying fields, normalised
};

const FIRST = [
  "Adaora", "Chidinma", "Folasade", "Ifeoluwa", "Kelechi", "Oluwaseun", "Temitope", "Uchenna", "Yetunde", "Zainab",
  "Abimbola", "Chinedu", "Damilola", "Emeka", "Funmilayo", "Gbenga", "Hadiza", "Ikechukwu", "Jumoke", "Kayode",
  "Ladi", "Musa", "Nneka", "Obinna", "Rukayat", "Segun", "Tobiloba", "Usman", "Victoria", "Yakubu",
];
const LAST = [
  "Adeyemi", "Okafor", "Bello", "Eze", "Ogunleye", "Nwosu", "Abubakar", "Olaniyan", "Chukwu", "Danjuma",
  "Ibrahim", "Okonkwo", "Afolabi", "Umeh", "Salami", "Onyeka", "Yusuf", "Adebayo", "Nnamdi", "Ajayi",
  "Ekwueme", "Lawal", "Obi", "Oyelaran", "Mohammed", "Akinola", "Ihejirika", "Sanni", "Udo", "Balogun",
];
const PREFIXES = ["0803", "0806", "0813", "0816", "0703", "0706", "0805", "0807", "0802", "0808", "0812", "0809", "0817", "0903", "0906"];

export function profileTable(t: Table, canaryDomain?: string): ColumnProfile[] {
  return t.header.map((name, ci) => {
    const vals = t.rows.map((r) => (r[ci] ?? "").trim()).filter((v) => v !== "");
    const kind = detectKind(name, vals);
    const p: ColumnProfile = { name, kind, categories: [] };
    const distinct = [...new Set(vals)];
    p.distinct = vals.length ? Math.round((distinct.length / vals.length) * 100) / 100 : 0;
    if (kind === "id") {
      const m = vals[0]?.match(/^([A-Za-z]+-?)(\d+)$/);
      p.idPrefix = m?.[1] ?? "";
      p.idDigits = m?.[2].length ?? 6;
    } else if (kind === "number") {
      const nums = vals.map((v) => Number(v.replace(/,/g, ""))).filter((n) => Number.isFinite(n));
      p.min = Math.min(...nums);
      p.max = Math.max(...nums);
      p.decimals = Math.max(0, ...vals.map((v) => (v.split(".")[1] ?? "").length));
      if (distinct.length <= 3) p.categories = distinct; // flags like 0/1
    } else if (kind === "phone") {
      const v = vals[0] ?? "";
      p.phoneStyle = v.startsWith("+") ? "intl-plus" : v.startsWith("234") ? "intl" : "local";
    } else if (kind === "email") {
      const domains = vals.map((v) => v.split("@")[1]?.toLowerCase()).filter(Boolean);
      p.emailDomain = canaryDomain || mostCommon(domains) || "example.com";
      const initials = vals.filter((v) => /^[a-z]\.[a-z]+@/i.test(v)).length;
      p.emailStyle = initials > vals.length / 2 ? "initial" : "dot";
    } else if (kind === "date") {
      const ts = vals.map((v) => Date.parse(v)).filter((n) => Number.isFinite(n));
      p.minDate = Math.min(...ts);
      p.maxDate = Math.max(...ts);
      p.dateStyle = vals.some((v) => v.includes("T")) ? "datetime" : "date";
    } else if (kind === "city" || kind === "text") {
      p.categories = distinct.length <= Math.max(12, vals.length / 2) ? distinct : distinct.slice(0, 50);
    }
    return p;
  });
}

// mulberry32, seeded from the salt so a license's canaries can be rebuilt.
function rng(seed: string) {
  let a = parseInt(sha256Hex(seed).slice(0, 8), 16);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateCanaries(
  t: Table,
  opts: { count: number; seed: string; canaryDomain?: string; avoid?: Set<string>; profile?: ColumnProfile[] },
): Canary[] {
  const profile = opts.profile ?? profileTable(t, opts.canaryDomain);
  if (profile.some(isCustomKey)) {
    throw new Error("this dataset's canaries are written by Claude, and Claude could not be reached; try again");
  }
  if (!profile.some((p) => KEY_KINDS.includes(p.kind) && p.kind !== "name")) {
    throw new Error(
      "this dataset has no id, email or phone column, so the built-in generator cannot make unique canaries; " +
        "Claude can (LEAKTRACE_AI=claude)",
    );
  }
  const rand = rng(opts.seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];
  const realNames = new Set(
    profile.flatMap((p, ci) => (p.kind === "name" ? t.rows.map((r) => normalize("name", r[ci] ?? "")) : [])),
  );
  const usedIds = new Set(profile.flatMap((p, ci) => (p.kind === "id" ? t.rows.map((r) => normalize("id", r[ci] ?? "")) : [])));
  const avoid = opts.avoid ?? new Set<string>();
  const out: Canary[] = [];

  let guard = 0;
  while (out.length < opts.count && guard++ < opts.count * 50) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const full = `${first} ${last}`;
    if (realNames.has(normalize("name", full))) continue;
    const values: Record<string, string> = {};

    for (const p of profile) {
      values[p.name] = fakeValue(p, { first, last, full }, rand, pick, usedIds);
    }
    const c = { values, digest: canaryDigest(profile, values) };
    if (avoid.has(c.digest) || out.some((o) => o.digest === c.digest)) continue;
    avoid.add(c.digest);
    out.push(c);
  }
  return out;
}

function fakeValue(
  p: ColumnProfile,
  who: { first: string; last: string; full: string },
  rand: () => number,
  pick: <T>(xs: T[]) => T,
  usedIds: Set<string>,
): string {
  switch (p.kind) {
    case "name":
      if (/first/i.test(p.name)) return who.first;
      if (/last|sur/i.test(p.name)) return who.last;
      return who.full;
    case "email": {
      const local =
        p.emailStyle === "initial"
          ? `${who.first[0]}.${who.last}`
          : `${who.first}.${who.last}${rand() < 0.3 ? Math.floor(rand() * 90 + 10) : ""}`;
      return `${local.toLowerCase()}@${p.emailDomain}`;
    }
    case "phone": {
      const local = pick(PREFIXES) + String(Math.floor(rand() * 1e7)).padStart(7, "0");
      if (p.phoneStyle === "intl-plus") return "+234" + local.slice(1);
      if (p.phoneStyle === "intl") return "234" + local.slice(1);
      return local;
    }
    case "id": {
      for (;;) {
        const n = String(Math.floor(rand() * 10 ** (p.idDigits ?? 6))).padStart(p.idDigits ?? 6, "0");
        const id = (p.idPrefix ?? "") + n;
        if (!usedIds.has(normalize("id", id))) {
          usedIds.add(normalize("id", id));
          return id;
        }
      }
    }
    case "number": {
      if (p.categories.length) return pick(p.categories);
      const lo = p.min ?? 0;
      const hi = p.max ?? 100;
      const v = lo + rand() * (hi - lo);
      if (p.decimals) return v.toFixed(p.decimals);
      // round like the real data: big money values end in hundreds or thousands
      const step = hi >= 100000 ? 1000 : hi >= 1000 ? 100 : 1;
      return String(Math.round(v / step) * step);
    }
    case "date": {
      const ts = (p.minDate ?? Date.now()) + rand() * ((p.maxDate ?? Date.now()) - (p.minDate ?? Date.now()));
      const iso = new Date(ts).toISOString();
      return p.dateStyle === "datetime" ? iso.slice(0, 16) + ":00" : iso.slice(0, 10);
    }
    default:
      return p.categories.length ? pick(p.categories) : "";
  }
}

// The digest names one canary by its identifying fields (id, name, email,
// phone), normalised so it survives reformatting. These digests go into the
// license commitment.
export function canaryDigest(profile: ColumnProfile[], values: Record<string, string>): string {
  const parts = profile
    .filter(isKey)
    .map((p) => `${p.kind}=${normalize(p.kind, values[p.name] ?? "")}`)
    .sort();
  return sha256Hex("leaktrace-canary-v1|" + parts.join("|"));
}

// Checks canary rows written by Claude and keeps only the ones that are safe
// to plant: every column filled, formats that match the column, and
// fingerprint values that collide with no real row, no other canary and no
// earlier license. The model's rows are never trusted as they come.
export function acceptCanaryRows(
  t: Table,
  profile: ColumnProfile[],
  rows: Record<string, string>[],
  opts: { count: number; canaryDomain?: string; avoid?: Set<string> },
): { canaries: Canary[]; rejected: number } {
  const keyCols = profile.filter(isKey);
  if (!keyCols.length) throw new Error("no fingerprint columns to build canaries from");
  const real = new Map<string, Set<string>>();
  for (const p of keyCols) {
    const ci = t.header.indexOf(p.name);
    real.set(p.name, new Set(t.rows.map((r) => normalize(p.kind, r[ci] ?? "")).filter(Boolean)));
  }
  const avoid = opts.avoid ?? new Set<string>();
  const seen = new Map<string, Set<string>>(keyCols.map((p) => [p.name, new Set<string>()]));
  const out: Canary[] = [];
  let rejected = 0;

  for (const raw of rows) {
    if (out.length >= opts.count) break;
    const values: Record<string, string> = {};
    let ok = true;
    for (const p of profile) {
      let v = String(raw[p.name] ?? "").trim().replace(/[\r\n]+/g, " ");
      if (p.kind === "email" && opts.canaryDomain && v.includes("@")) v = v.split("@")[0] + "@" + opts.canaryDomain;
      if (!fits(p, v)) {
        ok = false;
        break;
      }
      values[p.name] = v;
    }
    if (ok) {
      for (const p of keyCols) {
        const n = normalize(p.kind, values[p.name]);
        // a fingerprint value must be new: not a real row's, not another canary's
        if (!n || seen.get(p.name)!.has(n) || real.get(p.name)!.has(n)) ok = false;
      }
    }
    const digest = ok ? canaryDigest(profile, values) : "";
    if (!ok || avoid.has(digest)) {
      rejected++;
      continue;
    }
    for (const p of keyCols) seen.get(p.name)!.add(normalize(p.kind, values[p.name]));
    avoid.add(digest);
    out.push({ values, digest });
  }
  return { canaries: out, rejected };
}

function fits(p: ColumnProfile, v: string): boolean {
  if (!v) return !isKey(p); // non-key cells may be blank, as in real data
  switch (p.kind) {
    case "email":
      return /^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(v);
    case "phone":
      return /^\+?[\d\s()-]{7,18}$/.test(v);
    case "id":
      return p.idPrefix !== undefined && p.idDigits !== undefined
        ? new RegExp(`^${p.idPrefix.replace(/[^\w-]/g, "")}\\d{${p.idDigits}}$`).test(v)
        : v.length <= 40;
    case "number": {
      const n = Number(v.replace(/,/g, ""));
      if (!Number.isFinite(n)) return false;
      if (p.categories.length) return p.categories.includes(v);
      const span = (p.max ?? n) - (p.min ?? n);
      return n >= (p.min ?? n) - span * 0.1 && n <= (p.max ?? n) + span * 0.1;
    }
    case "date":
      return Number.isFinite(Date.parse(v));
    default:
      return v.length <= 200;
  }
}

// Builds a partner's copy: the real rows with the canaries mixed in at
// random positions.
export function buildPartnerCopy(t: Table, canaries: Canary[], seed: string): Table {
  const rand = rng(seed + ":positions");
  const rows = t.rows.map((r) => [...r]);
  for (const c of canaries) {
    const at = Math.floor(rand() * (rows.length + 1));
    rows.splice(at, 0, t.header.map((h) => c.values[h] ?? ""));
  }
  return { header: [...t.header], rows };
}

function mostCommon(xs: string[]): string | undefined {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
}
