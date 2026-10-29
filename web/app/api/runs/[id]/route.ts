import { staleCheck } from "@/lib/agent/pipeline";
import { getRun } from "@/lib/store";

export async function GET(_request: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const { id } = await params;
  const run = await getRun(id);
  if (!run) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json(await staleCheck(run), { headers: { "Cache-Control": "no-store" } });
}
