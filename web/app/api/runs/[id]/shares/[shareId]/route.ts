import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { getShare, updateShare } from "@/lib/share";

const schema = z.object({
  revoked: z.literal(true).optional(),
  showPrices: z.boolean().optional(),
  showResults: z.boolean().optional(),
});

/** Turn a link off or change what it shows. A revoked link stays off. */
export async function PATCH(request: Request, { params }: RouteContext<"/api/runs/[id]/shares/[shareId]">) {
  const { id, shareId } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const share = await getShare(shareId);
  if (!share || share.runId !== id) return Response.json({ error: "not_found" }, { status: 404 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  return Response.json({ share: await updateShare(shareId, parsed.data) });
}
