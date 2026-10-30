import { requireWorkspace } from "@/lib/auth/access";
import { findCreator } from "@/lib/creators";
import { exportCreator } from "@/lib/privacy";

/** GDPR access request: everything the agency holds about this creator, as a JSON file. */
export async function GET(request: Request, { params }: RouteContext<"/api/creators/[key]/export">) {
  const { key } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const entry = await findCreator(ws.workspace.id, key);
  if (!entry) return Response.json({ error: "not_found" }, { status: 404 });
  const data = await exportCreator(ws.workspace.id, entry);
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": `attachment; filename="creator-${key}.json"`, "Cache-Control": "no-store" },
  });
}
