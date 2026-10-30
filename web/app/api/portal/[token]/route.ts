import { clientIp, rateLimit } from "@/lib/guard";
import { markViewed, portalView, resolvePortal } from "@/lib/portal";
import { PortalError, portalAction, portalActionSchema } from "@/lib/portal/actions";
import { getRun } from "@/lib/store";
import { getWorkspace } from "@/lib/workspace";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers });

async function load(token: string) {
  const record = await resolvePortal(token);
  if (!record) return null;
  const run = await getRun(record.runId);
  const deal = run?.outreach?.deals.find((d) => d.id === record.dealId);
  return run && deal ? { record, run, deal } : null;
}

/** Public: the creator's view of their own collaboration. */
export async function GET(request: Request, { params }: RouteContext<"/api/portal/[token]">) {
  const { token } = await params;
  if (!(await rateLimit(`portal-view:${clientIp(request)}`, 600))) return Response.json({ error: "rate_limited" }, { status: 429, headers });
  const found = await load(token);
  if (!found) return notFound();
  await markViewed(found.record);
  const workspace = found.run.workspaceId ? await getWorkspace(found.run.workspaceId) : null;
  return Response.json(portalView(found.run, found.deal, workspace), { headers });
}

/** Public: the creator sends their address, accepts the agreement, submits a draft… */
export async function POST(request: Request, { params }: RouteContext<"/api/portal/[token]">) {
  const { token } = await params;
  const found = await load(token);
  if (!found) return notFound();
  if (!(await rateLimit(`portal-action:${found.record.dealId}:${clientIp(request)}`, 60))) return Response.json({ error: "rate_limited" }, { status: 429, headers });
  const parsed = portalActionSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400, headers });
  try {
    const run = await portalAction(found.record, parsed.data);
    const deal = run.outreach!.deals.find((d) => d.id === found.record.dealId)!;
    const workspace = run.workspaceId ? await getWorkspace(run.workspaceId) : null;
    return Response.json(portalView(run, deal, workspace), { headers });
  } catch (err) {
    if (err instanceof PortalError) return Response.json({ error: err.message }, { status: err.message === "file_too_large" ? 413 : 409, headers });
    throw err;
  }
}
