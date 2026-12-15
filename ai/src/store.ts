// Postgres key-value store for the vault (works with Neon's free tier).
// One table: the vault JSON under "vault", each file under "file:<name>".

import pg from "pg";

export class PgStore {
  private pool: pg.Pool;

  constructor(url: string) {
    this.pool = new pg.Pool({ connectionString: url, max: 3 });
  }

  async init() {
    await this.pool.query(
      "create table if not exists leaktrace_kv (key text primary key, value text not null, updated_at timestamptz not null default now())",
    );
  }

  async all(): Promise<Map<string, string>> {
    const r = await this.pool.query<{ key: string; value: string }>("select key, value from leaktrace_kv");
    return new Map(r.rows.map((x) => [x.key, x.value]));
  }

  async put(key: string, value: string) {
    await this.pool.query(
      "insert into leaktrace_kv (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value, updated_at = now()",
      [key, value],
    );
  }
}
