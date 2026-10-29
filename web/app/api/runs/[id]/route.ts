import { staleCheck } from "@/lib/agent/pipeline";
import { requireRun } from "@/lib/auth/access";

export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  return Response.json(await staleCheck(access.run), { headers: { "Cache-Control": "no-store" } });
}
