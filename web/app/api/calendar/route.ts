import { requireWorkspace } from "@/lib/auth/access";
import { listCalendar } from "@/lib/calendar";
import { hasFeed } from "@/lib/calendar/feed";

/** Every date across the agency's collaborations. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [events, feed] = await Promise.all([listCalendar(ws.workspace.id), hasFeed(ws.user.email)]);
  return Response.json({ events, me: ws.user.email, feed }, { headers: { "Cache-Control": "no-store" } });
}
