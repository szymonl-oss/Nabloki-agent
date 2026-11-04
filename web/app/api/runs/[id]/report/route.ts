import { requireRun } from "@/lib/auth/access";
import { withUsageScope } from "@/lib/agent/usage";
import { AgentError } from "@/lib/agent/engine";
import { buildReport } from "@/lib/results/policy";
import { writeReport } from "@/lib/results/report";
import { updateRun } from "@/lib/store";

export const maxDuration = 120;

/** Numbers for the results page (always computed fresh). */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/report">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run } = access;
  return Response.json({ report: buildReport(run), summary: run.outreach?.report ?? null }, { headers: { "Cache-Control": "no-store" } });
}

/** Writes a new summary of the results. */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/report">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run } = access;
  if (!run.outreach) return Response.json({ error: "not_found" }, { status: 404 });
  try {
    const { text, at, report } = await withUsageScope(run.workspaceId, () => writeReport(run));
    await updateRun(id, (r) => {
      if (r.outreach) r.outreach.report = { text, at };
    });
    return Response.json({ report, summary: { text, at } });
  } catch (err) {
    if (err instanceof AgentError) return Response.json({ error: err.code }, { status: 502 });
    throw err;
  }
}
