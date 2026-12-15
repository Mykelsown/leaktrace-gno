import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { parseCsv, toCsv, type Table } from "../src/csv.js";
import { computeCommitment, sha256Hex } from "../src/hash.js";
import { normPhone, normName } from "../src/normalize.js";
import { generateCanaries, buildPartnerCopy, profileTable } from "../src/canary.js";
import { matchLeak } from "../src/matcher.js";
import { parseQevalResult } from "../src/gno.js";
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
  process.env.GNO_RPC = "http://127.0.0.1:1"; // no chain: linking skips the on-chain check
  const server = createServer(createApp(new Vault(dir)));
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
    await post(`/api/datasets/${ds.id}/licenses`, { partner, label: "Bureau", canaries: 4 });

    const copy = await (await fetch(`${base}/api/licenses/${lic.id}/copy.csv`)).text();
    assert.equal(sha256Hex(copy), lic.copyHash);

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
  } finally {
    server.close();
  }
});
