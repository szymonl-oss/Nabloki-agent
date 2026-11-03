import { requireWorkspace } from "@/lib/auth/access";
import { conversionKey } from "@/lib/tracking";

/** The key the brand's site sends with conversions; POST makes a new one (the old stops working). */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  return Response.json({ key: await conversionKey(ws.workspace.id) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "owner_only" }, { status: 403 });
  return Response.json({ key: await conversionKey(ws.workspace.id, true) });
}
