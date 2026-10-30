import { requireRun } from "@/lib/auth/access";
import { getPortal, portalUrl, rotatePortal } from "@/lib/portal";

/** The creator's portal link for the team to copy, and when the creator last opened it. */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/deals/[dealId]/portal">) {
  const { id, dealId } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const deal = access.run.outreach?.deals.find((d) => d.id === dealId);
  if (!deal) return Response.json({ error: "not_found" }, { status: 404 });
  const url = await portalUrl(access.run, deal, new URL(request.url).origin);
  return Response.json({ url, lastViewedAt: (await getPortal(dealId))?.lastViewedAt ?? null }, { headers: { "Cache-Control": "no-store" } });
}

/** A new link: the one in earlier emails stops working (e.g. it was forwarded by mistake). */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/deals/[dealId]/portal">) {
  const { id, dealId } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const deal = access.run.outreach?.deals.find((d) => d.id === dealId);
  if (!deal) return Response.json({ error: "not_found" }, { status: 404 });
  await rotatePortal(access.run, dealId);
  return Response.json({ url: await portalUrl(access.run, deal, new URL(request.url).origin), lastViewedAt: null });
}
