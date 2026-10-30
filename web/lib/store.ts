import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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
// feedback requests don't overwrite each other's changes (file store). Kept on
// globalThis because Next loads separate module copies for route handlers and
// instrumentation, and they must share one lock table.
const g = globalThis as { __nablokiRunLocks?: Map<string, Promise<unknown>> };
const locks = (g.__nablokiRunLocks ??= new Map<string, Promise<unknown>>());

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
export async function updateRun(id: string, mutate: (run: Run) => void, opts: { touch?: boolean } = {}): Promise<Run> {
  // Housekeeping (retention) passes touch: false so an old campaign doesn't look recently active.
  const touch = opts.touch ?? true;
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    return sql.begin(async (tx) => {
      const rows = await tx<{ data: Run }[]>`select data from runs where id = ${id} for update`;
      const run = rows[0]?.data;
      if (!run) throw new Error(`run ${id} not found`);
      mutate(run);
      if (touch) run.updatedAt = new Date().toISOString();
      await tx`update runs set data = ${tx.json(run as never)}, updated_at = now() where id = ${id}`;
      return run;
    }) as Promise<Run>;
  }

  return withLock(id, async () => {
    const run = await getRun(id);
    if (!run) throw new Error(`run ${id} not found`);
    mutate(run);
    if (touch) run.updatedAt = new Date().toISOString();
    const tmp = `${runFile(id)}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await writeFile(tmp, JSON.stringify(run));
    await rename(tmp, runFile(id));
    return run;
  });
}

/** Runs whose outreach is active (not paused), for the background tick. */
export async function listActiveOutreachRunIds(): Promise<string[]> {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    const rows = await sql<{ id: string }[]>`
      select id from runs
      where data->'outreach' is not null and data->'outreach' <> 'null'::jsonb
        and coalesce((data->'outreach'->>'paused')::boolean, false) = false`;
    return rows.map((r) => r.id);
  }
  const { readdir } = await import("node:fs/promises");
  const dir = path.join(dataDir(), "runs");
  const files = await readdir(dir).catch(() => [] as string[]);
  const ids: string[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const run = await getRun(f.slice(0, -5));
    if (run?.outreach && !run.outreach.paused) ids.push(run.id);
  }
  return ids;
}

/** Every campaign id (housekeeping jobs). */
export async function listAllRunIds(): Promise<string[]> {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    return (await sql<{ id: string }[]>`select id from runs`).map((r) => r.id);
  }
  const { readdir } = await import("node:fs/promises");
  const files = await readdir(path.join(dataDir(), "runs")).catch(() => [] as string[]);
  return files.filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5));
}

/** All runs for the same brand website (by hostname), newest first. */
export async function listRunsForHost(host: string): Promise<Run[]> {
  const norm = host.replace(/^www\./, "").toLowerCase();
  const matches = (r: Run) => {
    try {
      return new URL(r.input.url).hostname.replace(/^www\./, "").toLowerCase() === norm;
    } catch {
      return false;
    }
  };
  const sql = getSql();
  let runs: Run[];
  if (sql) {
    await ensureRunsTable();
    const rows = await sql<{ data: Run }[]>`select data from runs where data->'input'->>'url' ilike ${"%" + norm + "%"} order by updated_at desc limit 50`;
    runs = rows.map((r) => r.data);
  } else {
    const { readdir } = await import("node:fs/promises");
    const files = await readdir(path.join(dataDir(), "runs")).catch(() => [] as string[]);
    runs = [];
    for (const f of files) {
      if (!f.endsWith(".json")) continue;
      const run = await getRun(f.slice(0, -5));
      if (run) runs.push(run);
    }
    runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }
  return runs.filter(matches);
}

/** Runs owned by an account, newest first (summary fields only are used by the list). */
export async function listRunsByOwner(ownerId: string): Promise<Run[]> {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    const rows = await sql<{ data: Run }[]>`select data from runs where data->>'ownerId' = ${ownerId} order by updated_at desc limit 100`;
    return rows.map((r) => r.data);
  }
  const { readdir } = await import("node:fs/promises");
  const files = await readdir(path.join(dataDir(), "runs")).catch(() => [] as string[]);
  const runs: Run[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const run = await getRun(f.slice(0, -5));
    if (run?.ownerId === ownerId) runs.push(run);
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

async function allRuns(): Promise<Run[]> {
  const { readdir } = await import("node:fs/promises");
  const files = await readdir(path.join(dataDir(), "runs")).catch(() => [] as string[]);
  const runs: Run[] = [];
  for (const f of files) {
    if (!f.endsWith(".json")) continue;
    const run = await getRun(f.slice(0, -5));
    if (run) runs.push(run);
  }
  return runs.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/** An agency's campaigns, optionally for one client, newest first. */
export async function listRunsByWorkspace(workspaceId: string, clientId?: string): Promise<Run[]> {
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    const rows = clientId
      ? await sql<{ data: Run }[]>`select data from runs where data->>'workspaceId' = ${workspaceId} and data->>'clientId' = ${clientId} order by updated_at desc limit 200`
      : await sql<{ data: Run }[]>`select data from runs where data->>'workspaceId' = ${workspaceId} order by updated_at desc limit 200`;
    return rows.map((r) => r.data);
  }
  return (await allRuns()).filter((r) => r.workspaceId === workspaceId && (!clientId || r.clientId === clientId));
}

/** Removes a campaign for good (agency deletion). */
export async function deleteRun(id: string) {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(id)) return;
  const sql = getSql();
  if (sql) {
    await ensureRunsTable();
    await sql`delete from runs where id = ${id}`;
    return;
  }
  await rm(runFile(id), { force: true });
}
