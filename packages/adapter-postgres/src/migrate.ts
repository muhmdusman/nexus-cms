import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import pg from "pg";

export interface MigrateOptions {
  /** A privileged connection: migrations create roles, extensions and schemas. */
  connectionString: string;
  directory: string;
  log?: (message: string) => void;
}

export interface MigrateResult {
  applied: string[];
  alreadyApplied: string[];
}

export class MigrationError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MigrationError";
  }
}

// Arbitrary constant: serializes concurrent runners (several containers starting together).
const LOCK_KEY = 7_281_990_341;
const FILE_RE = /^\d{8,14}_[a-z0-9_]+\.sql$/;

const checksum = (sql: string): string => createHash("sha256").update(sql.replace(/\r\n/g, "\n")).digest("hex");

/**
 * Applies the `.sql` files in `directory` in filename order, each in its own transaction, and records them in
 * `public.schema_migrations`. Safe to run repeatedly and from several processes at once.
 *
 * Applied migrations are immutable: if the content of an applied file has changed, this stops with an error
 * instead of silently diverging from what is in the database. Fix forward with a new file.
 */
export async function runMigrations(options: MigrateOptions): Promise<MigrateResult> {
  const log = options.log ?? (() => {});
  const names = (await readdir(options.directory)).filter((n) => n.endsWith(".sql")).sort();
  const bad = names.filter((n) => !FILE_RE.test(n));
  if (bad.length > 0) throw new MigrationError(`migration file names must look like 20261129000001_description.sql: ${bad.join(", ")}`);
  const files = await Promise.all(names.map(async (name) => ({ name, sql: await readFile(join(options.directory, name), "utf8") })));

  const client = new pg.Client({ connectionString: options.connectionString });
  await client.connect();
  try {
    await client.query("select pg_advisory_lock($1)", [LOCK_KEY]);
    await client.query(`create table if not exists public.schema_migrations (
      version text primary key,
      checksum text not null,
      applied_at timestamptz not null default now()
    )`);
    const done = new Map(
      (await client.query<{ version: string; checksum: string }>("select version, checksum from public.schema_migrations")).rows.map((r) => [
        r.version,
        r.checksum,
      ]),
    );

    // Never continue past a tampered or missing history.
    for (const [version, sum] of done) {
      const file = files.find((f) => f.name === version);
      if (!file) throw new MigrationError(`database has migration ${version} but the file is missing from ${options.directory}`);
      if (checksum(file.sql) !== sum) {
        throw new MigrationError(
          `migration ${version} was modified after it was applied. Applied migrations are immutable: revert the change and add a new migration.`,
        );
      }
    }

    const result: MigrateResult = { applied: [], alreadyApplied: [...done.keys()].sort() };
    for (const file of files) {
      if (done.has(file.name)) continue;
      log(`applying ${file.name}`);
      try {
        await client.query("begin");
        await client.query(file.sql);
        await client.query("insert into public.schema_migrations (version, checksum) values ($1, $2)", [file.name, checksum(file.sql)]);
        await client.query("commit");
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw new MigrationError(`migration ${file.name} failed and was rolled back: ${e instanceof Error ? e.message : String(e)}`, { cause: e });
      }
      result.applied.push(file.name);
    }
    return result;
  } finally {
    await client.query("select pg_advisory_unlock($1)", [LOCK_KEY]).catch(() => {});
    await client.end();
  }
}
