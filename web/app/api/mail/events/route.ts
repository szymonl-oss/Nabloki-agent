import { managedMailEnabled } from "@/lib/outreach/managed";
import { handleMailEvent, secretOk } from "@/lib/outreach/managedWebhooks";

/** Bounces and complaints from the managed mailbox's provider: {type, email, from} or {events: [...]}. */
export async function POST(request: Request) {
  if (!managedMailEnabled()) return Response.json({ error: "not_configured" }, { status: 404 });
  if (!secretOk(request)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const body = (await request.json().catch(() => null)) as { events?: unknown[] } | null;
  if (!body) return Response.json({ error: "invalid_payload" }, { status: 400 });
  const events = (Array.isArray(body.events) ? body.events : [body]) as { type?: unknown; email?: unknown; from?: unknown }[];
  let handled = 0;
  for (const e of events.slice(0, 500)) if (await handleMailEvent(e)) handled++;
  return Response.json({ handled });
}
