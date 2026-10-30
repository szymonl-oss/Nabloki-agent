import { getUser } from "@/lib/auth";
import { listCalendar, type CalendarEvent } from "@/lib/calendar";
import { resolveFeed } from "@/lib/calendar/feed";
import { toIcs } from "@/lib/calendar/ics";
import { siteUrl } from "@/lib/site";
import { getWorkspace } from "@/lib/workspace";

const TITLES: Record<CalendarEvent["kind"], [string, string]> = {
  draft_due: ["Szkic", "Draft due"],
  publish_due: ["Publikacja", "Publication due"],
  posting: ["Planowana publikacja", "Planned post"],
  published: ["Opublikowano", "Published"],
  shipped: ["Wysłano produkt", "Product shipped"],
  contract_sent: ["Umowa wysłana", "Contract sent"],
  checkpoint: ["Wyniki", "Results check"],
};

/** The subscription feed (no session: the private token in the URL is the key). */
export async function GET(request: Request, { params }: RouteContext<"/api/calendar/feed/[token]">) {
  const { token } = await params;
  const feed = await resolveFeed(token);
  const user = feed ? await getUser(feed.email) : null;
  if (!feed || !user || user.workspaceId !== feed.workspaceId) return new Response("Not found", { status: 404 });
  const lang = new URL(request.url).searchParams.get("lang") === "en" ? "en" : "pl";
  const i = lang === "pl" ? 0 : 1;
  const workspace = await getWorkspace(feed.workspaceId);
  const events = await listCalendar(feed.workspaceId);
  const ics = toIcs(events, {
    name: `Nabloki · ${workspace?.name ?? ""}`,
    title: (e) => `${TITLES[e.kind][i]}${e.day ? ` +${e.day}d` : ""}: ${e.creatorName}${e.clientName ? ` (${e.clientName})` : ""}`,
    url: (e) => `${siteUrl}/${lang}/app/${e.runId}?tab=deals&deal=${e.dealId}`,
  });
  return new Response(ics, { headers: { "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": 'inline; filename="nabloki.ics"', "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });
}
