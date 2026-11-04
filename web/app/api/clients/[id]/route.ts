import { z } from "zod";
import { requireClient } from "@/lib/auth/access";
import { isPublicUrl, normalizeInputUrl } from "@/lib/guard";
import { outreachSettingsSchema } from "@/lib/outreach/schemas";
import { listRunsByWorkspace } from "@/lib/store";
import { runSummary } from "@/lib/summary";
import { updateClient } from "@/lib/workspace";

export async function GET(request: Request, { params }: RouteContext<"/api/clients/[id]">) {
  const { id } = await params;
  const access = await requireClient(request, id);
  if (access instanceof Response) return access;
  const runs = await listRunsByWorkspace(access.workspace.id, id);
  return Response.json({ client: access.client, runs: runs.map(runSummary) }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url").optional(),
  brief: z.string().trim().max(4000).optional(),
  settings: outreachSettingsSchema.nullable().optional(),
  requireClientContentApproval: z.boolean().optional(),
  requireClientCreatorApproval: z.boolean().optional(),
  reportEmail: z.email().max(254).nullable().optional(),
});

export async function PATCH(request: Request, { params }: RouteContext<"/api/clients/[id]">) {
  const { id } = await params;
  const access = await requireClient(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  return Response.json({ client: await updateClient(id, parsed.data) });
}
