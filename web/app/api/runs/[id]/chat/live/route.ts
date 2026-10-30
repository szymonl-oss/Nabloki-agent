import { requireRun } from "@/lib/auth/access";

/** Light, frequent poll while the agent answers: the turn's steps, not the whole run. */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/chat/live">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run } = access;
  return Response.json(
    { busy: Boolean(run.chatBusy), activity: run.chatActivity ?? [], chatLength: run.chat?.length ?? 0 },
    { headers: { "Cache-Control": "no-store" } },
  );
}
