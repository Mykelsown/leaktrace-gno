// The owner's private vault: master files, partner copies, and each
// license's secret salt and canaries. None of this goes on-chain; the realm
// only ever sees hashes and, at report time, the revealed digests.

import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, renameSync, cpSync } from "node:fs";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import type { Canary, ColumnProfile } from "./canary.js";
import { PgStore } from "./store.js";

export type VaultLicense = {
  id: string;
  datasetId: string;
  chainLicenseId: number | null;
  partner: string;
  label: string;
  salt: string;
  canaries: Canary[];
  canaryAuthor?: "claude" | "rules";
  links?: Record<string, number>; // chain id -> license id on that chain
  digests: string[];
  commitment: string;
  copyHash: string;
  copyFile: string;
  // set when the partner downloaded their copy with a signed request
  delivery?: CopyDelivery;
  createdAt: string;
};

export type CopyDelivery = { ticket: string; nonce: string; ackHeight: number; deliveredAt: string };

export type VaultDataset = {
  id: string;
  chainDatasetId: number | null;
  name: string;
  dataHash: string;
  rows: number;
  file: string;
  profile: ColumnProfile[];
  canaryDesign?: "claude" | "rules";
  links?: Record<string, number>; // chain id -> dataset id on that chain
  createdAt: string;
};

export type InboxMessage = { to: string; from: string; subject: string; receivedAt: string };

type VaultData = { datasets: VaultDataset[]; licenses: VaultLicense[]; inbox: InboxMessage[] };

export class Vault {
  readonly dir: string;
  private data: VaultData;
  // With DATABASE_URL set, the vault lives in Postgres (e.g. Neon) and the
  // disk is only a cache. Writes are queued and awaited by flush().
  private db: PgStore | null = null;
  private files = new Map<string, string>();
  private pending: Promise<void> = Promise.resolve();

  // Opens the vault, from Postgres when DATABASE_URL is set.
  static async open(dir?: string, url = process.env.DATABASE_URL): Promise<Vault> {
    const v = new Vault(dir);
    if (url) await v.useDatabase(new PgStore(url));
    return v;
  }

  private async useDatabase(db: PgStore) {
    await db.init();
    let rows = await db.all();
    if (!rows.has("vault")) {
      // first start: import whatever is on disk (the seed or a local vault)
      rows = new Map([["vault", JSON.stringify(this.data)]]);
      const fdir = join(this.dir, "files");
      for (const f of readdirSync(fdir)) rows.set("file:" + f, readFileSync(join(fdir, f), "utf8"));
      for (const [k, v] of rows) await db.put(k, v);
    }
    this.data = JSON.parse(rows.get("vault")!);
    this.data.inbox ??= [];
    this.useChain();
    for (const [k, v] of rows) if (k.startsWith("file:")) this.files.set(k.slice(5), v);
    this.db = db;
  }

  private queue(key: string, value: string) {
    const db = this.db!;
    this.pending = this.pending.then(() => db.put(key, value));
  }

  // Waits until every write so far is stored.
  async flush() {
    await this.pending;
  }

  get storage() {
    return this.db ? "postgres" : "disk";
  }

  constructor(dir = process.env.LEAKTRACE_DATA || "./data") {
    this.dir = resolve(dir);
    mkdirSync(join(this.dir, "files"), { recursive: true });
    const f = join(this.dir, "vault.json");
    // A host with a throwaway disk starts from the demo seed (LEAKTRACE_SEED=./seed).
    const seed = process.env.LEAKTRACE_SEED;
    if (!existsSync(f) && seed && existsSync(join(seed, "vault.json"))) cpSync(seed, this.dir, { recursive: true });
    this.data = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : { datasets: [], licenses: [], inbox: [] };
    this.data.inbox ??= [];
    this.useChain();
  }

  // The same vault can serve several chains (testnet and mainnet). Each
  // record keeps its on-chain id per chain in links; chainDatasetId and
  // chainLicenseId always show the id on the chain this service runs
  // against (GNO_CHAIN_ID), or null if it was never put there.
  readonly chain = process.env.GNO_CHAIN_ID || "dev";
  private useChain() {
    // records made before links existed were all made on this chain
    const legacy = process.env.LEAKTRACE_LEGACY_CHAIN || "onyx-1";
    for (const d of this.data.datasets) {
      d.links ??= d.chainDatasetId !== null ? { [legacy]: d.chainDatasetId } : {};
      d.chainDatasetId = d.links[this.chain] ?? null;
    }
    for (const l of this.data.licenses) {
      l.links ??= l.chainLicenseId !== null ? { [legacy]: l.chainLicenseId } : {};
      l.chainLicenseId = l.links[this.chain] ?? null;
    }
  }

  private save() {
    if (this.db) return this.queue("vault", JSON.stringify(this.data));
    const f = join(this.dir, "vault.json");
    writeFileSync(f + ".tmp", JSON.stringify(this.data, null, 2));
    renameSync(f + ".tmp", f);
  }

  newId() {
    return randomUUID().slice(0, 8);
  }

  writeFile(name: string, content: string): string {
    const safe = name.replace(/[^a-zA-Z0-9._-]/g, "_");
    if (this.db) {
      this.files.set(safe, content);
      this.queue("file:" + safe, content);
      return safe;
    }
    writeFileSync(join(this.dir, "files", safe), content);
    return safe;
  }

  readFile(name: string): string {
    if (this.db) {
      const c = this.files.get(name);
      if (c === undefined) throw new Error("file not found: " + name);
      return c;
    }
    return readFileSync(join(this.dir, "files", name), "utf8");
  }

  datasets() {
    return this.data.datasets;
  }
  dataset(id: string) {
    return this.data.datasets.find((d) => d.id === id);
  }
  datasetByChainId(chainId: number) {
    return this.data.datasets.find((d) => d.chainDatasetId === chainId);
  }
  addDataset(d: VaultDataset) {
    this.data.datasets.push(d);
    this.save();
  }
  updateDataset(id: string, patch: Partial<VaultDataset>) {
    const d = this.dataset(id);
    if (!d) throw new Error("dataset not found");
    Object.assign(d, patch);
    if (patch.chainDatasetId !== undefined) {
      d.links ??= {};
      if (patch.chainDatasetId === null) delete d.links[this.chain];
      else d.links[this.chain] = patch.chainDatasetId;
    }
    this.save();
    return d;
  }

  licenses(datasetId?: string) {
    return this.data.licenses.filter((l) => !datasetId || l.datasetId === datasetId);
  }
  license(id: string) {
    return this.data.licenses.find((l) => l.id === id);
  }
  addLicense(l: VaultLicense) {
    this.data.licenses.push(l);
    this.save();
  }
  updateLicense(id: string, patch: Partial<VaultLicense>) {
    const l = this.license(id);
    if (!l) throw new Error("license not found");
    Object.assign(l, patch);
    if (patch.chainLicenseId !== undefined) {
      l.links ??= {};
      if (patch.chainLicenseId === null) delete l.links[this.chain];
      else l.links[this.chain] = patch.chainLicenseId;
    }
    this.save();
    return l;
  }

  inbox() {
    return this.data.inbox;
  }
  addInbox(m: InboxMessage) {
    this.data.inbox.push(m);
    this.save();
  }
}
