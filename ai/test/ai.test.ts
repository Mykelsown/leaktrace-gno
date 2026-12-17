import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { parseCsv, toCsv, type Table } from "../src/csv.js";
import { computeCommitment, copyTicket, sha256Hex } from "../src/hash.js";
import { normPhone, normName } from "../src/normalize.js";
import { generateCanaries, buildPartnerCopy, profileTable, acceptCanaryRows, canaryDigest } from "../src/canary.js";
import { matchLeak } from "../src/matcher.js";
import { parseQevalResult, type ChainState } from "../src/gno.js";
import { Vault } from "../src/vault.js";
import { createApp } from "../src/server.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const loans = readFileSync(join(here, "../../sample-data/loan-applicants.csv"), "utf8");
const customers = readFileSync(join(here, "../../sample-data/customers.csv"), "utf8");

test("commitment matches the realm's ComputeCommitment format", () => {
  const a = "a".repeat(64);
  const b = "b".repeat(64);
  // realm: sha256(salt + ":" + normalised digests)
  assert.equal(computeCommitment("salt", [a, b]), sha256Hex(`salt:${a},${b}`));
  assert.equal(computeCommitment("salt", ` ${a.toUpperCase()} , ${b},`), computeCommitment("salt", [a, b]));
});

test("normalisers survive common reformatting", () => {
  assert.equal(normPhone("08039430815"), normPhone("+234 803 943 0815"));
  assert.equal(normPhone("(0803) 943-0815"), normPhone("2348039430815"));
  assert.equal(normName("Hauwa Lawal"), normName("LAWAL, Hauwa"));
});

test("csv round trip with quotes and commas", () => {
  const t: Table = { header: ["a", "b"], rows: [["x, y", 'say "hi"']] };
  assert.deepEqual(parseCsv(toCsv(t)), t);
});

test("canaries look like real rows and differ per partner", () => {
  const t = parseCsv(loans);
  const prof = profileTable(t);
  const kinds = Object.fromEntries(prof.map((p) => [p.name, p.kind]));
  assert.equal(kinds.email, "email");
  assert.equal(kinds.phone, "phone");
  assert.equal(kinds.applicant_id, "id");

  const a = generateCanaries(t, { count: 5, seed: "s1" });
  const b = generateCanaries(t, { count: 5, seed: "s2" });
  assert.equal(a.length, 5);
  assert.equal(new Set([...a, ...b].map((c) => c.digest)).size, 10);
  for (const c of a) {
    assert.match(c.values.applicant_id, /^LA-\d{5}$/);
    assert.match(c.values.phone, /^0\d{10}$/);
    assert.match(c.values.email, /^[a-z]+\.[a-z]+\d*@example\.com$/);
    assert.ok(!t.rows.some((r) => r[0] === c.values.applicant_id), "canary id must not collide with a real id");
    const [first, last] = c.values.full_name.toLowerCase().split(" ");
    assert.ok(c.values.email.startsWith(`${first}.${last}`), "email should match the name");
  }
  // same seed gives the same canaries, so a license can be rebuilt
  assert.deepEqual(generateCanaries(t, { count: 5, seed: "s1" }), a);

  const copy = buildPartnerCopy(t, a, "s1");
  assert.equal(copy.rows.length, t.rows.length + 5);
});

function setup(csv: string) {
  const t = parseCsv(csv);
  const profile = profileTable(t);
  const courier = generateCanaries(t, { count: 5, seed: "courier" });
  const bureau = generateCanaries(t, { count: 5, seed: "bureau" });
  const licenses = [
    { licenseId: 0, label: "Courier Co", canaries: courier },
    { licenseId: 1, label: "Credit Bureau", canaries: bureau },
  ];
  return { t, profile, courier, bureau, licenses };
}

test("matcher names the right partner in a clean leaked copy", async () => {
  const { t, profile, courier, licenses } = setup(loans);
  const leaked = buildPartnerCopy(t, courier, "courier");
  const r = await matchLeak(leaked, profile, licenses);
  assert.equal(r.best?.label, "Courier Co");
  assert.equal(r.best?.matched, 5);
  assert.ok(r.best!.confidence >= 95);
  assert.equal(r.licenses.find((l) => l.label === "Credit Bureau")?.matched, 0);
});

test("matcher survives renamed columns, reformatting, sampling and no header", async () => {
  const { t, profile, bureau, licenses } = setup(loans);
  const copy = buildPartnerCopy(t, bureau, "bureau");
  const col = (n: string) => copy.header.indexOf(n);
  // leaker keeps 4 columns, renames them, reformats phones and names,
  // uppercases emails, keeps a sample of rows, shuffles, drops the header
  const rows = copy.rows
    .filter((_, i) => i % 3 !== 0)
    .map((r) => [
      r[col("email")].toUpperCase(),
      r[col("full_name")].split(" ").reverse().join(", "),
      "+234 " + r[col("phone")].slice(1, 4) + " " + r[col("phone")].slice(4),
      r[col("city")],
    ])
    .reverse();
  const leaked: Table = { header: rows[0], rows: rows.slice(1) };
  const r = await matchLeak(leaked, profile, licenses);
  assert.equal(r.headerless, true);
  assert.equal(r.best?.label, "Credit Bureau");
  assert.ok(r.best!.matched >= 2, `expected at least 2 canaries, got ${r.best?.matched}`);
  assert.ok(r.best!.confidence >= 90);
});

test("matcher returns no match for the clean master file", async () => {
  const { t, profile, licenses } = setup(customers);
  const r = await matchLeak(t, profile, licenses);
  assert.equal(r.best, null);
});

test("qeval output parsing", () => {
  assert.equal(parseQevalResult('("{\\"a\\":1}" string)\n'), '{"a":1}');
  assert.equal(parseQevalResult("(3 int)"), 3);
  assert.equal(parseQevalResult("(true bool)"), true);
});

test("API: register, license, copy, match and scan the paste feed", async () => {
  const dir = mkdtempSync(join(tmpdir(), "leaktrace-"));
  process.env.GNO_RPC = "http://127.0.0.1:1";
  // no chain at first: linking skips the on-chain check
  let chain: ChainState | null = null;
  const chainState = async () => {
    if (!chain) throw new Error("no chain");
    return chain;
  };
  const server = createServer(createApp(new Vault(dir), { chainState }));
  await new Promise<void>((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (path: string, body: unknown) => {
    const res = await fetch(base + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json()) as any;
    if (!res.ok) throw new Error(`${path}: ${json.error}`);
    return json;
  };
  try {
    const ds = await post("/api/datasets", { name: "Loan applicants", csv: loans });
    assert.equal(ds.dataHash, sha256Hex(loans));
    await post(`/api/datasets/${ds.id}/link`, { chainDatasetId: 0 });
    const partner = "g1vh7krmmzfua5xjmkatvmx09z37w34lsvd2mxa5";
    const lic = await post(`/api/datasets/${ds.id}/licenses`, { partner, label: "Courier Co", canaries: 4 });
    assert.match(lic.commitment, /^[0-9a-f]{64}$/);
    assert.equal(lic.salt, undefined, "salt must never leave the vault through the list API");
    await post(`/api/licenses/${lic.id}/link`, { chainLicenseId: 0 });
    const bureau = "g1jg8mtutu9khhfwc4nxmuhcpftf0pajdhfvsqf5";
    await post(`/api/datasets/${ds.id}/licenses`, { partner: bureau, label: "Bureau", canaries: 4 });

    // one license per wallet per dataset
    const issue = (who: string, label: string) =>
      fetch(`${base}/api/datasets/${ds.id}/licenses`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ partner: who, label, canaries: 4 }) });
    assert.equal((await issue(partner, "Courier Co again")).status, 503, "can't check the chain, so no second license");
    assert.equal((await issue(bureau, "Bureau again")).status, 409, "the wallet's first license is not on-chain yet");

    // only the partner's signed request on-chain unlocks the copy
    const copyUrl = `${base}/api/licenses/${lic.id}/copy.csv`;
    assert.equal((await fetch(copyUrl)).status, 403, "no download without a signed request");
    const nonce = "ab".repeat(32);
    const onChain = {
      id: 0, datasetId: 0, partner, label: "Courier Co", commitment: lic.commitment, status: "active",
      issuedHeight: 1, copyHash: "", ackHeight: 0, ackCount: 0,
    };
    chain = { datasets: [], licenses: [onChain], reports: [] };
    const dup = await issue(partner, "Courier Co again");
    assert.equal(dup.status, 409, "the wallet already holds an active license");
    assert.match(((await dup.json()) as any).error, /already holds license 0/);
    assert.equal((await fetch(`${copyUrl}?nonce=${nonce}`)).status, 425, "request not on-chain yet");
    onChain.copyHash = sha256Hex("someone else's request");
    onChain.ackHeight = 4;
    assert.equal((await fetch(`${copyUrl}?nonce=${nonce}`)).status, 425, "a different signed hash does not unlock it");
    onChain.copyHash = copyTicket(lic.copyHash, nonce);
    onChain.ackHeight = 5;
    const res = await fetch(`${copyUrl}?nonce=${nonce}`);
    assert.equal(res.status, 200);
    const copy = await res.text();
    assert.equal(sha256Hex(copy), lic.copyHash);
    assert.equal((await fetch(`${copyUrl}?nonce=${nonce}`)).status, 409, "a request works once");
    const listed = ((await (await fetch(`${base}/api/datasets`)).json()) as any[])[0].licenses[0];
    assert.equal(listed.delivery.nonce, nonce);
    assert.equal(listed.delivery.ackHeight, 5);
    assert.equal(copyTicket(listed.copyHash, listed.delivery.nonce), onChain.copyHash, "anyone can check the partner signed for this copy");
    onChain.status = "revoked";
    onChain.copyHash = copyTicket(lic.copyHash, "cd".repeat(32));
    assert.equal((await fetch(`${copyUrl}?nonce=${"cd".repeat(32)}`)).status, 403, "a revoked license gets nothing");
    chain = null;

    const m = await post(`/api/datasets/${ds.id}/match`, { csv: copy, source: "https://paste.example/x" });
    assert.equal(m.best.label, "Courier Co");
    assert.equal(m.best.licenseId, 0);
    assert.equal(computeCommitment(m.reveal.salt, m.reveal.digests), lic.commitment);
    assert.ok(m.draft.note.length > 0 && m.draft.note.length <= 500);

    let scan = await post(`/api/datasets/${ds.id}/scan`, {});
    assert.equal(scan.verdict, "no_match");

    mkdirSync(join(dir, "paste-feed"));
    writeFileSync(join(dir, "paste-feed", "paste-8812.txt"), "fresh nigeria loan leads, dm for more\n" + copy);
    await post("/api/inbox", { to: "nobody@example.org", from: "x@y.z", subject: "hello" });
    scan = await post(`/api/datasets/${ds.id}/scan`, {});
    assert.equal(scan.verdict, "match_found");
    assert.equal(scan.evidence[0].match.label, "Courier Co");
    assert.equal(scan.draft.licenseId, 0);
    assert.equal(scan.inboxHits.length, 0);

    // once revoked, the wallet can get a new license
    chain = { datasets: [], licenses: [{ ...onChain, status: "revoked" }], reports: [] };
    assert.equal((await issue(partner, "Courier Co renewed")).status, 200);
  } finally {
    server.close();
  }
});

// Canaries for data without ids, emails or phones ------------------------------

const recipes = [
  "dish,cuisine,main_ingredient,spice,cook_minutes,serves",
  "Ofada stew,Yoruba,palm oil,iru,90,6",
  "Egusi soup,Igbo,melon seed,uziza,60,8",
  "Banga soup,Urhobo,palm fruit,banga spice,75,6",
  "Miyan kuka,Hausa,baobab leaf,daddawa,45,4",
  "Afang soup,Efik,afang leaf,uyayak,70,8",
  "Edikang ikong,Efik,waterleaf,crayfish,65,8",
].join("\n");

function recipeProfile() {
  const t = parseCsv(recipes);
  // what designCanariesWithClaude returns for this table: dish is the fingerprint
  const profile = profileTable(t).map((p) => (p.name === "dish" ? { ...p, key: true, note: "Nigerian soup or stew name" } : p));
  return { t, profile };
}

test("the built-in generator refuses data it cannot fingerprint", () => {
  assert.throws(() => generateCanaries(parseCsv(recipes), { count: 3, seed: "x" }), /no id, email or phone/);
  const { t, profile } = recipeProfile();
  assert.throws(() => generateCanaries(t, { count: 3, seed: "x", profile }), /written by Claude/);
});

test("model-written canary rows are checked before use", () => {
  const { t, profile } = recipeProfile();
  const rows = [
    { dish: "Egusi soup", cuisine: "Igbo", main_ingredient: "melon seed", spice: "uziza", cook_minutes: "60", serves: "8" }, // real dish
    { dish: "Ukodo with uda", cuisine: "Urhobo", main_ingredient: "yam", spice: "uda", cook_minutes: "80", serves: "6" },
    { dish: "ukodo  with UDA", cuisine: "Urhobo", main_ingredient: "yam", spice: "uda", cook_minutes: "80", serves: "6" }, // duplicate
    { dish: "Atama pepper broth", cuisine: "Efik", main_ingredient: "atama leaf", spice: "uyayak", cook_minutes: "999", serves: "4" }, // out of range
    { dish: "Atama pepper broth", cuisine: "Efik", main_ingredient: "atama leaf", spice: "uyayak", cook_minutes: "55", serves: "4" },
    { dish: "", cuisine: "Hausa", main_ingredient: "okra", spice: "daddawa", cook_minutes: "40", serves: "4" }, // blank fingerprint
  ];
  const { canaries, rejected } = acceptCanaryRows(t, profile, rows, { count: 5 });
  assert.deepEqual(canaries.map((c) => c.values.dish), ["Ukodo with uda", "Atama pepper broth"]);
  assert.equal(rejected, 4);
  assert.equal(new Set(canaries.map((c) => c.digest)).size, 2);
});

test("the matcher finds invented fingerprints after the columns are renamed", async () => {
  const { t, profile } = recipeProfile();
  const make = (dish: string) => ({ dish, cuisine: "Efik", main_ingredient: "atama leaf", spice: "uyayak", cook_minutes: "55", serves: "4" });
  const a = acceptCanaryRows(t, profile, [make("Atama pepper broth"), make("Smoked Ekpang nkukwo")], { count: 2 }).canaries;
  const b = acceptCanaryRows(t, profile, [make("Ofe owerri with ugu"), make("Gbegiri with ewedu")], { count: 2 }).canaries;
  const copy = buildPartnerCopy(t, a, "chef-a");
  const leaked: Table = {
    header: ["Meal", "Region", "Base", "Seasoning", "Minutes", "Portions"],
    rows: copy.rows.map((r) => [r[0].toUpperCase(), ...r.slice(1)]),
  };
  const res = await matchLeak(leaked, profile, [
    { licenseId: 0, label: "Restaurant A", canaries: a },
    { licenseId: 1, label: "Restaurant B", canaries: b },
  ]);
  assert.equal(res.best?.label, "Restaurant A");
  assert.equal(res.best?.matched, 2);
  assert.equal(res.best!.confidence, 85); // 1 - 0.3^(2 x 0.8)
  assert.equal(res.licenses.find((l) => l.label === "Restaurant B")?.matched, 0);
});

test("fingerprints of existing licenses are unchanged", () => {
  const seed = JSON.parse(readFileSync(join(here, "../seed/vault.json"), "utf8"));
  for (const l of seed.licenses) {
    const ds = seed.datasets.find((d: { id: string }) => d.id === l.datasetId);
    assert.deepEqual(l.canaries.map((c: { values: Record<string, string> }) => canaryDigest(ds.profile, c.values)), l.digests);
  }
});

test("a real-world name alone is not a canary hit", async () => {
  const { t, profile } = recipeProfile();
  const make = (dish: string) => ({ dish, cuisine: "Hausa", main_ingredient: "sorrel leaves", spice: "daddawa", cook_minutes: "50", serves: "6" });
  const a = acceptCanaryRows(t, profile, [make("Miyan rama"), make("Miyan zogale")], { count: 2 }).canaries;
  // another chef's file: same dish names, different everything else
  const other: Table = {
    header: ["dish", "cuisine", "main_ingredient", "spice", "cook_minutes", "serves"],
    rows: [["Miyan rama", "Hausa", "hemp leaves", "kuli kuli", "35", "3"], ["Miyan zogale", "Hausa", "moringa", "groundnut", "30", "2"]],
  };
  const res = await matchLeak(other, profile, [{ licenseId: 0, label: "Restaurant A", canaries: a }]);
  assert.equal(res.best, null);
  // the planted rows themselves, reformatted, still match
  const leaked: Table = { header: other.header, rows: a.map((c) => [c.values.dish.toUpperCase(), "Hausa", "sorrel leaves", "daddawa", "50 min", "6"]) };
  assert.equal((await matchLeak(leaked, profile, [{ licenseId: 0, label: "Restaurant A", canaries: a }])).best?.matched, 2);
});

test("vault keeps on-chain ids per chain", () => {
  const dir = mkdtempSync(join(tmpdir(), "lt-chains-"));
  const seed = join(here, "../seed");
  const prev = { chain: process.env.GNO_CHAIN_ID, seed: process.env.LEAKTRACE_SEED };
  try {
    process.env.LEAKTRACE_SEED = seed;
    process.env.GNO_CHAIN_ID = "onyx-1";
    const onyx = new Vault(dir);
    assert.equal(onyx.datasets()[0].chainDatasetId, 0); // seed records were made on Onyx

    process.env.GNO_CHAIN_ID = "gnoland-1";
    const main = new Vault(dir);
    const d = main.datasets()[0];
    assert.equal(d.chainDatasetId, null); // not on mainnet yet
    main.updateDataset(d.id, { chainDatasetId: 7 });
    main.updateLicense(main.licenses()[0].id, { chainLicenseId: 3 });

    assert.equal(new Vault(dir).datasets()[0].chainDatasetId, 7);
    process.env.GNO_CHAIN_ID = "onyx-1";
    const back = new Vault(dir);
    assert.equal(back.datasets()[0].chainDatasetId, 0); // the Onyx link survives
    assert.equal(back.licenses()[0].chainLicenseId, 0);
  } finally {
    process.env.GNO_CHAIN_ID = prev.chain;
    process.env.LEAKTRACE_SEED = prev.seed;
    if (prev.chain === undefined) delete process.env.GNO_CHAIN_ID;
    if (prev.seed === undefined) delete process.env.LEAKTRACE_SEED;
  }
});

test("daily AI limit: calls over the limit throw, so callers fall back", async () => {
  const { useBudget } = await import("../src/llm.js");
  const prev = process.env.LEAKTRACE_DAILY_LIMIT;
  try {
    delete process.env.LEAKTRACE_DAILY_LIMIT;
    for (let i = 0; i < 50; i++) useBudget(10); // no limit set
    process.env.LEAKTRACE_DAILY_LIMIT = "12";
    // the counter carries over within the day, so measure from a fresh limit
    let ok = 0;
    for (let i = 0; i < 20; i++) {
      try { useBudget(1); ok++; } catch (e) { assert.match((e as Error).message, /daily AI limit/); }
    }
    assert.ok(ok <= 12, `allowed ${ok} calls over a limit of 12`);
    assert.throws(() => useBudget(10), /daily AI limit/);
  } finally {
    if (prev === undefined) delete process.env.LEAKTRACE_DAILY_LIMIT; else process.env.LEAKTRACE_DAILY_LIMIT = prev;
  }
});
