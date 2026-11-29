import { resolve } from "node:path";
import { MigrationError, runMigrations } from "./migrate.ts";

/**
 *   node migrate-cli.ts [directory]
 * Uses MIGRATE_DATABASE_URL if set (a privileged role), otherwise DATABASE_URL.
 * Directory defaults to MIGRATIONS_DIR, then ./database/migrations.
 */
const connectionString = process.env.MIGRATE_DATABASE_URL || process.env.DATABASE_URL;
if (!connectionString) {
  console.error("Set DATABASE_URL (or MIGRATE_DATABASE_URL) to migrate.");
  process.exit(2);
}
const directory = resolve(process.argv[2] ?? process.env.MIGRATIONS_DIR ?? "database/migrations");

try {
  const r = await runMigrations({ connectionString, directory, log: (m) => console.log(m) });
  console.log(r.applied.length === 0 ? `database is up to date (${r.alreadyApplied.length} migrations applied)` : `applied ${r.applied.length} migration(s)`);
} catch (e) {
  console.error(e instanceof MigrationError ? e.message : e);
  process.exit(1);
}
