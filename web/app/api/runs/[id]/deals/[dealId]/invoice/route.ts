import { requireRun } from "@/lib/auth/access";
import { invoiceFile } from "@/lib/portal/actions";

/** The invoice a creator uploaded in their portal. */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/deals/[dealId]/invoice">) {
  const { id, dealId } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  if (!access.run.outreach?.deals.some((d) => d.id === dealId)) return Response.json({ error: "not_found" }, { status: 404 });
  const file = await invoiceFile(dealId);
  if (!file) return Response.json({ error: "not_found" }, { status: 404 });
  const name = file.name.replace(/[^\w.\- ]+/g, "_");
  return new Response(Buffer.from(file.data, "base64"), {
    headers: { "Content-Type": file.type, "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
}
