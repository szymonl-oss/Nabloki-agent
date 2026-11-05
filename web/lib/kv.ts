// Tiny document store for small collections (users, sessions, invites):
// Postgres table `kv` when DATABASE_URL is set, JSON files in .data/ otherwise.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir, ensureTable, getSql } from "./db";

const ensureKv = () =>
  ensureTable(
    "kv",
    (sql) => sql`
      create table if not exists kv (
        collection text not null,
        id text not null,
        data jsonb not null,
        updated_at timestamptz not null default now(),
        primary key (collection, id)
      )`,
  );

const file = (collection: string) => path.join(dataDir(), `${collection}.json`);

const g = globalThis as { __nablokiKvLocks?: Map<string, Promise<unknown>> };
const locks = (g.__nablokiKvLocks ??= new Map<string, Promise<unknown>>());
async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

async function readAll<T>(collection: string): Promise<Record<string, T>> {
  try {
    return JSON.parse(await readFile(file(collection), "utf8")) as Record<string, T>;
  } catch {
    return {};
  }
}

async function writeAll<T>(collection: string, data: Record<string, T>) {
  await mkdir(dataDir(), { recursive: true });
  const tmp = `${file(collection)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, file(collection));
}

export async function kvGet<T>(collection: string, id: string): Promise<T | null> {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    const rows = await sql<{ data: T }[]>`select data from kv where collection = ${collection} and id = ${id}`;
    return rows[0]?.data ?? null;
  }
  return (await readAll<T>(collection))[id] ?? null;
}

export async function kvSet<T>(collection: string, id: string, data: T) {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    await sql`
      insert into kv (collection, id, data) values (${collection}, ${id}, ${sql.json(data as never)})
      on conflict (collection, id) do update set data = excluded.data, updated_at = now()`;
    return;
  }
  await withLock(collection, async () => {
    const all = await readAll<T>(collection);
    all[id] = data;
    await writeAll(collection, all);
  });
}

/**
 * Reads, changes and writes one document as a single step, so two saves at the same moment
 * (e.g. the time zone and the agency name) can't overwrite each other. `change` returns the
 * new document, or null to leave it as it is.
 */
export async function kvUpdate<T>(collection: string, id: string, change: (current: T | null) => T | null): Promise<T | null> {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    return sql.begin(async (tx) => {
      const rows = await tx<{ data: T }[]>`select data from kv where collection = ${collection} and id = ${id} for update`;
      const next = change(rows[0]?.data ?? null);
      if (next === null) return rows[0]?.data ?? null;
      await tx`
        insert into kv (collection, id, data) values (${collection}, ${id}, ${tx.json(next as never)})
        on conflict (collection, id) do update set data = excluded.data, updated_at = now()`;
      return next;
    }) as Promise<T | null>;
  }
  return withLock(collection, async () => {
    const all = await readAll<T>(collection);
    const next = change(all[id] ?? null);
    if (next === null) return all[id] ?? null;
    all[id] = next;
    await writeAll(collection, all);
    return next;
  });
}

export async function kvDelete(collection: string, id: string) {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    await sql`delete from kv where collection = ${collection} and id = ${id}`;
    return;
  }
  await withLock(collection, async () => {
    const all = await readAll(collection);
    delete all[id];
    await writeAll(collection, all);
  });
}

export async function kvList<T>(collection: string): Promise<T[]> {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    const rows = await sql<{ data: T }[]>`select data from kv where collection = ${collection} order by updated_at desc`;
    return rows.map((r) => r.data);
  }
  return Object.values(await readAll<T>(collection));
}

/** Documents of one collection with their ids (for removing several by a field). */
export async function kvEntries<T>(collection: string): Promise<{ id: string; data: T }[]> {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    return sql<{ id: string; data: T }[]>`select id, data from kv where collection = ${collection}`;
  }
  return Object.entries(await readAll<T>(collection)).map(([id, data]) => ({ id, data }));
}

/** Every document of every collection (backups). */
export async function kvDump(): Promise<{ collection: string; id: string; data: unknown }[]> {
  const sql = getSql();
  if (sql) {
    await ensureKv();
    return sql<{ collection: string; id: string; data: unknown }[]>`select collection, id, data from kv order by collection, id`;
  }
  const { readdir } = await import("node:fs/promises");
  const names = (await readdir(dataDir()).catch(() => [] as string[])).filter((f) => f.endsWith(".json"));
  const out: { collection: string; id: string; data: unknown }[] = [];
  for (const name of names) {
    const collection = name.slice(0, -5);
    for (const [id, data] of Object.entries(await readAll(collection))) out.push({ collection, id, data });
  }
  return out;
}
