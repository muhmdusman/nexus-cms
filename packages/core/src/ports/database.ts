export interface QueryResult<R> {
  rows: R[];
  rowCount: number;
}

export interface SqlClient {
  query<R = Record<string, unknown>>(sql: string, params?: readonly unknown[]): Promise<QueryResult<R>>;
}

export interface Transaction extends SqlClient {}

/**
 * Database port. NEXUS targets PostgreSQL only, but through the wire protocol, so the same adapter
 * serves local Postgres, managed Postgres, and Supabase (connection string). No provider SDK is needed.
 *
 * `asUser` runs `fn` in one transaction with `SET LOCAL ROLE authenticated` and
 * `request.jwt.claims = {"sub": userId}` so Row Level Security applies exactly as in production.
 * `asService` runs as the privileged service role for trusted jobs (workers, migrations of data).
 * `asAnonymous` runs as `anon` (public delivery).
 */
export interface Database {
  asUser<T>(userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T>;
  asAnonymous<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  asService<T>(fn: (tx: Transaction) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
