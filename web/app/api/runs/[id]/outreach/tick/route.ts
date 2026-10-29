import { after } from "next/server";
import { tick } from "@/lib/outreach/runner";
import { requireRun } from "@/lib/auth/access";

export const maxDuration = 300;
const MIN_INTERVAL_MS = 3000;

/**
 * Lets an open page nudge the negotiator (useful on serverless hosts without a
 * long-running timer). Throttled, and a no-op while a tick is already running.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/outreach/tick">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run } = access;
  if (!run.outreach) return Response.json({ error: "not_found" }, { status: 404 });
  const last = run.outreach.lastTickAt ? new Date(run.outreach.lastTickAt).getTime() : 0;
  if (Date.now() - last >= MIN_INTERVAL_MS) after(() => tick(id));
  return new Response(null, { status: 202 });
}
