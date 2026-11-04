import postgres from "postgres";

let sql: postgres.Sql | null = null;

/** The database address: DATABASE_URL, or POSTGRES_URL as some Vercel database integrations name it. */
export const databaseUrl = () => process.env.DATABASE_URL?.trim() || process.env.POSTGRES_URL?.trim() || null;

/** Shared Postgres client, or null when no database is set (local dev falls back to files). */
export function getSql() {
  const url = databaseUrl();
  if (!url) return null;
  sql ??= postgres(url, { max: 5 });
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

/**
 * On Vercel the files a server writes don't last, so without a database nothing is saved:
 * sign-up and sign-in say so plainly instead of failing in confusing ways.
 */
export const storageProblem = () => (process.env.VERCEL && !databaseUrl() ? ("database_missing" as const) : null);

export const dataDir = () => process.env.NABLOKI_DATA_DIR || `${process.cwd()}/.data`;

/**
 * Runs `fn` only if no other server instance is running it for the same key (Postgres
 * advisory lock on a dedicated connection). Without a database, there's one process
 * and the caller's in-memory guard is enough. Returns false when someone else holds it.
 */
export async function withExclusiveLock(key: string, fn: () => Promise<void>): Promise<boolean> {
  const client = getSql();
  if (!client) {
    await fn();
    return true;
  }
  const conn = await client.reserve();
  try {
    const [{ locked }] = await conn<{ locked: boolean }[]>`select pg_try_advisory_lock(hashtext(${key})) as locked`;
    if (!locked) return false;
    try {
      await fn();
    } finally {
      await conn`select pg_advisory_unlock(hashtext(${key}))`;
    }
    return true;
  } finally {
    conn.release();
  }
}
