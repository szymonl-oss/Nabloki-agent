import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { findCreator, getCreatorRecord, updateCreatorRecord } from "@/lib/creators";
import { listRunsByWorkspace } from "@/lib/store";

/** One creator: history across clients, the team's notes, and campaigns they could join. */
export async function GET(request: Request, { params }: RouteContext<"/api/creators/[key]">) {
  const { key } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const creator = await findCreator(ws.workspace.id, key);
  if (!creator) return Response.json({ error: "not_found" }, { status: 404 });
  const record = await getCreatorRecord(ws.workspace.id, key);
  const runs = await listRunsByWorkspace(ws.workspace.id);
  const campaigns = runs
    .filter((r) => r.brand)
    .flatMap((r) => r.campaigns.filter((c) => !c.archived).map((c) => ({ runId: r.id, campaignId: c.id, label: `${r.brand!.name} · ${c.name}` })))
    .slice(0, 100);
  return Response.json(
    { creator, record: { notes: record?.notes ?? [], tags: record?.tags ?? [], blacklisted: record?.blacklisted ?? false, blacklistReason: record?.blacklistReason ?? null }, campaigns },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const schema = z.object({
  note: z.string().trim().min(1).max(2000).optional(),
  tags: z.array(z.string().trim().max(40)).max(20).optional(),
  blacklisted: z.boolean().optional(),
  blacklistReason: z.string().trim().max(500).nullable().optional(),
});

export async function PATCH(request: Request, { params }: RouteContext<"/api/creators/[key]">) {
  const { key } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const creator = await findCreator(ws.workspace.id, key);
  if (!creator) return Response.json({ error: "not_found" }, { status: 404 });
  const { note, ...rest } = parsed.data;
  const record = await updateCreatorRecord(ws.workspace.id, creator, { ...rest, ...(note ? { note: { by: ws.user.email, text: note } } : {}) });
  return Response.json({ record: { notes: record.notes, tags: record.tags, blacklisted: record.blacklisted, blacklistReason: record.blacklistReason } });
}
