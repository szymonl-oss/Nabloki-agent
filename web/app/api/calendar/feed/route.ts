import { requireWorkspace } from "@/lib/auth/access";
import { newFeedToken } from "@/lib/calendar/feed";

/** A new private subscription URL for this person (the previous one stops working). */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const locale = new URL(request.url).searchParams.get("locale") === "en" ? "en" : "pl";
  const token = await newFeedToken(ws.user.email, ws.workspace.id);
  return Response.json({ url: `${new URL(request.url).origin}/api/calendar/feed/${token}?lang=${locale}` }, { status: 201 });
}
