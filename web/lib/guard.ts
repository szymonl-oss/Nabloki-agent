// Keeps strangers from spending the Anthropic budget: an optional shared access
// code and a simple per-IP daily limit (in memory, per server instance).

const DAY = 24 * 60 * 60 * 1000;
const hits = new Map<string, number[]>();

export function clientIp(request: Request) {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "local";
}

export function checkAccess(request: Request): "ok" | "code_required" {
  const code = process.env.APP_ACCESS_CODE;
  if (!code) return "ok";
  const sent =
    request.headers.get("x-access-code") ??
    request.headers
      .get("cookie")
      ?.split(";")
      .map((c) => c.trim())
      .find((c) => c.startsWith("nabloki_access="))
      ?.slice("nabloki_access=".length);
  return sent && decodeURIComponent(sent) === code ? "ok" : "code_required";
}

export function checkRateLimit(request: Request, limit = Number(process.env.RUNS_PER_DAY ?? 20)) {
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
