import { managedMailEnabled } from "@/lib/outreach/managed";
import { parseInbound, routeInbound, secretOk } from "@/lib/outreach/managedWebhooks";

/** The managed mailbox's provider posts creators' replies here (JSON or raw MIME). */
export async function POST(request: Request) {
  if (!managedMailEnabled()) return Response.json({ error: "not_configured" }, { status: 404 });
  if (!secretOk(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const parsed = await parseInbound(request).catch(() => null);
  if (!parsed) return Response.json({ error: "invalid_payload" }, { status: 400 });
  // 200 even when no conversation matches, so the provider doesn't keep retrying.
  return Response.json({ queued: Boolean(await routeInbound(parsed.to, parsed.mail)) });
}
