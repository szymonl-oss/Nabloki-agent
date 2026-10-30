import { requireWorkspace } from "@/lib/auth/access";
import { deleteConnection, getConnection } from "@/lib/integrations";

/** Disconnects an account. The secret is deleted with it. */
export async function DELETE(request: Request, { params }: RouteContext<"/api/integrations/[id]">) {
  const { id } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const conn = await getConnection(id);
  if (!conn || conn.workspaceId !== ws.workspace.id) return Response.json({ error: "not_found" }, { status: 404 });
  await deleteConnection(id);
  return Response.json({ ok: true });
}
