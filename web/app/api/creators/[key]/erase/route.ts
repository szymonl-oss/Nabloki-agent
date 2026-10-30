import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { findCreator } from "@/lib/creators";
import { eraseCreator } from "@/lib/privacy";

const schema = z.object({ confirm: z.string().max(200) });

/** GDPR erasure: anonymises the creator in all campaigns and blocks future contact. Owners only. */
export async function POST(request: Request, { params }: RouteContext<"/api/creators/[key]/erase">) {
  const { key } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const entry = await findCreator(ws.workspace.id, key);
  if (!entry) return Response.json({ error: "not_found" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.confirm.trim() !== entry.name) return Response.json({ error: "confirm_mismatch" }, { status: 400 });
  return Response.json(await eraseCreator(ws.workspace.id, entry));
}
