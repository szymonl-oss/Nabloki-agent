import { ensureTable, getSql } from "./db";

// Keeps one account from spending the whole Anthropic budget: a simple daily
// limit (in memory, per server instance), plus URL validation for analyses.

const DAY = 24 * 60 * 60 * 1000;
const hits = new Map<string, number[]>();

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

export function checkRateLimit(request: Request, limit = Number(process.env.RUNS_PER_DAY || 20)) {
  const ip = clientIp(request);
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < DAY);
  if (recent.length >= limit) {
    hits.set(ip, recent);
    return false;
  }
  recent.push(now);
  hits.set(ip, recent);
  return true;
}

/** Only public http(s) hosts: no localhost, private ranges or bare IPs. */
export function isPublicUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false;
  const host = url.hostname.toLowerCase();
  if (!host.includes(".") || host.endsWith(".local") || host.endsWith(".internal") || host === "localhost") return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return false;
  return true;
}

export function normalizeInputUrl(raw: string) {
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/**
 * The same daily limit, shared by all server instances when there's a database
 * (counted in Postgres), otherwise in memory like checkRateLimit.
 */
export async function rateLimit(key: string, limit: number, windowMs = DAY): Promise<boolean> {
  const sql = getSql();
  if (!sql) return checkRateLimit(new Request("http://local/", { headers: { "x-real-ip": key } }), limit);
  await ensureTable("rate_limits", (db) => db`create table if not exists rate_limits (key text primary key, window_start timestamptz not null, count int not null)`);
  const [row] = await sql<{ count: number }[]>`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - (${windowMs} * interval '1 millisecond') then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - (${windowMs} * interval '1 millisecond') then now() else rate_limits.window_start end
    returning count`;
  return row.count <= limit;
}
