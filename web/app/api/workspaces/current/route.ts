import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { updateWorkspace } from "@/lib/workspace";

export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  return Response.json({ workspace: ws.workspace, role: ws.user.workspaceRole ?? "member" }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  logoUrl: z.string().url().max(500).refine((u) => u.startsWith("https://"), "https only").nullable().optional(),
});

/** Agency name and the look of the client-facing pages (owners only). */
export async function PATCH(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  return Response.json({ workspace: await updateWorkspace(ws.workspace.id, parsed.data) });
}
