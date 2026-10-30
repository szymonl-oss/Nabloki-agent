import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { createShare, isActive, listShares, shareUrl } from "@/lib/share";

/** The campaign's client links (never the tokens: those are only shown once). */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/shares">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const shares = (await listShares(id)).map((s) => ({ ...s, active: isActive(s) }));
  return Response.json({ shares }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({
  showPrices: z.boolean().default(false),
  showResults: z.boolean().default(true),
  days: z.number().int().min(1).max(365).default(30),
});

export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/shares">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => ({})));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const workspaceId = access.run.workspaceId ?? access.user.workspaceId;
  if (!workspaceId) return Response.json({ error: "no_workspace" }, { status: 409 });
  const { share, token } = await createShare({ runId: id, workspaceId, createdBy: access.user.email, ...parsed.data });
  return Response.json({ share, url: shareUrl(new URL(request.url).origin, access.run.locale, token) }, { status: 201 });
}
