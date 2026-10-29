import postgres from "postgres";

let sql: postgres.Sql | null = null;

/** Shared Postgres client, or null when DATABASE_URL isn't set (local dev falls back to files). */
export function getSql() {
  if (!process.env.DATABASE_URL) return null;
  sql ??= postgres(process.env.DATABASE_URL, { max: 5 });
  return sql;
}

/** Runs a `create table if not exists` once per process. */
export function ensureTable(key: string, create: (sql: postgres.Sql) => Promise<unknown>) {
  const client = getSql();
  if (!client) return Promise.resolve();
  ready[key] ??= create(client);
  return ready[key];
}

const ready: Record<string, Promise<unknown>> = {};

export const dataDir = () => process.env.NABLOKI_DATA_DIR ?? `${process.cwd()}/.data`;
