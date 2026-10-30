import { z } from "zod";
import { requireRun, requireWorkspace } from "@/lib/auth/access";
import { copyIntoCampaign, findCreator, getCreatorRecord } from "@/lib/creators";
import { getRun, updateRun } from "@/lib/store";

const schema = z.object({ runId: z.string().min(1).max(64), campaignId: z.string().min(1).max(64) });

/** Proposes a creator from the database in a campaign; from there the usual flow applies. */
export async function POST(request: Request, { params }: RouteContext<"/api/creators/[key]/add">) {
  const { key } = await params;
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const access = await requireRun(request, parsed.data.runId);
  if (access instanceof Response) return access;
  if (access.run.workspaceId !== ws.workspace.id) return Response.json({ error: "not_found" }, { status: 404 });
  if ((await getCreatorRecord(ws.workspace.id, key))?.blacklisted) return Response.json({ error: "blacklisted" }, { status: 409 });

  const entry = await findCreator(ws.workspace.id, key);
  const last = entry?.appearances.at(-1);
  const sourceRun = last ? await getRun(last.runId) : null;
  const source = sourceRun?.creators.find((c) => entry!.profiles.some((p) => c.profiles.some((x) => x.url === p.url)) || c.name === entry!.name);
  if (!entry || !source) return Response.json({ error: "not_found" }, { status: 404 });
  const campaign = access.run.campaigns.find((c) => c.id === parsed.data.campaignId && !c.archived);
  if (!campaign) return Response.json({ error: "campaign_not_found" }, { status: 404 });
  if (access.run.creators.some((c) => !c.archived && c.campaignId === campaign.id && c.name === entry.name)) return Response.json({ error: "already_in_campaign" }, { status: 409 });

  await updateRun(access.run.id, (r) => {
    r.creators.push(copyIntoCampaign(r, entry, source, campaign.id));
  });
  return Response.json({ ok: true, runId: access.run.id }, { status: 201 });
}
