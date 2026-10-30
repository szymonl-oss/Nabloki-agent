// Errors from requests and background work: always logged, and sent to a webhook
// (Slack-compatible) when ERROR_WEBHOOK_URL is set, at most once a minute per message.
const recent = new Map<string, number>();

export function reportError(err: unknown, context: Record<string, unknown> = {}) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[nabloki] ${context.where ?? "error"}:`, err, context);
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url) return;
  const key = `${context.where ?? ""}:${message}`;
  const now = Date.now();
  if ((recent.get(key) ?? 0) > now - 60_000) return;
  recent.set(key, now);
  const details = Object.entries(context)
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
  fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: `:rotating_light: Nabloki ${process.env.NODE_ENV ?? ""}: ${message.slice(0, 500)}${details ? `\n${details}` : ""}` }),
    signal: AbortSignal.timeout(5_000),
  }).catch(() => {});
}
