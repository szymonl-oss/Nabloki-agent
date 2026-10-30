import { requireRun } from "@/lib/auth/access";
import { reportView } from "@/lib/share/view";
import { getWorkspace } from "@/lib/workspace";

/** Data for the client-facing PDF report (?prices=1 to include budgets and fees). */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/report/client">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const prices = new URL(request.url).searchParams.get("prices") === "1";
  const workspace = access.run.workspaceId ? await getWorkspace(access.run.workspaceId) : null;
  return Response.json(await reportView(access.run, workspace, prices), { headers: { "Cache-Control": "no-store" } });
}
