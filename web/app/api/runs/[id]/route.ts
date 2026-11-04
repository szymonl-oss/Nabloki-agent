import { after } from "next/server";
import { fillGaps, resumeInterrupted, staleCheck } from "@/lib/agent/pipeline";
import { requireRun } from "@/lib/auth/access";

// Picking up interrupted work runs after the answer, in this same function.
export const maxDuration = 300;

export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run, resume } = await resumeInterrupted(access.run, await staleCheck(access.run));
  if (resume) after(() => fillGaps(id));
  return Response.json(run, { headers: { "Cache-Control": "no-store" } });
}
