import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir, ensureTable, getSql } from "./db";
import type { Run } from "./agent/schemas";

const ensureRunsTable = () =>
  ensureTable(
    "runs",
    (sql) => sql`
      create table if not exists runs (
        id text primary key,
        data jsonb not null,
        updated_at timestamptz not null default now()
      )`,
  );

const runFile = (id: string) => path.join(dataDir(), "runs", `${id}.json`);

// Serialises read-modify-write per run inside this process, so the pipeline and
// feedback requests don't overwrite each other's changes (file store).
const locks = new Map<string, Promise<unknown>>();

async function withLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
  const previous = locks.get(id) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(fn);
  locks.set(id, next);
  try {
    return await next;
  } finally {
    if (locks.get(id) === next) locks.delete(id);
  }
}

export async function createRun(run: Run) {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    await sql`insert into runs (id, data) values (${run.id}, ${sql.json(run as never)})`;
    return;
  }
  await mkdir(path.dirname(runFile(run.id)), { recursive: true });
  await writeFile(runFile(run.id), JSON.stringify(run));
}

export async function getRun(id: string): Promise<Run | null> {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id)) return null;
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    const rows = await sql<{ data: Run }[]>`select data from runs where id = ${id}`;
    return rows[0]?.data ?? null;
  }
  try {
    return JSON.parse(await readFile(runFile(id), "utf8")) as Run;
  } catch {
    return null;
  }
}

/** Atomically applies `mutate` to the latest stored version of the run and returns the result. */
export async function updateRun(id: string, mutate: (run: Run) => void): Promise<Run> {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    return sql.begin(async (tx) => {
      const rows = await tx<{ data: Run }[]>`select data from runs where id = ${id} for update`;
      const run = rows[0]?.data;
      if (!run) throw new Error(`run ${id} not found`);
      mutate(run);
      run.updatedAt = new Date().toISOString();
      await tx`update runs set data = ${tx.json(run as never)}, updated_at = now() where id = ${id}`;
      return run;
    }) as Promise<Run>;
  }

  return withLock(id, async () => {
    const run = await getRun(id);
    if (!run) throw new Error(`run ${id} not found`);
    mutate(run);
    run.updatedAt = new Date().toISOString();
    const tmp = `${runFile(id)}.tmp`;
    await writeFile(tmp, JSON.stringify(run));
    await rename(tmp, runFile(id));
    return run;
  });
}
