import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { listPayments, markPaid, paymentsCsv } from "@/lib/payments";

/** Invoices waiting for a transfer, across campaigns; `?format=csv` for the bank or accounting. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const rows = await listPayments(ws.workspace.id);
  const url = new URL(request.url);
  if (url.searchParams.get("format") === "csv") {
    const pl = url.searchParams.get("locale") !== "en";
    return new Response(paymentsCsv(rows, pl), {
      headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="nabloki-${pl ? "do-zaplaty" : "to-pay"}-${new Date().toISOString().slice(0, 10)}.csv"`, "Cache-Control": "no-store" },
    });
  }
  return Response.json({ payments: rows }, { headers: { "Cache-Control": "no-store" } });
}

const id = z.string().min(1).max(64);
const schema = z.object({ items: z.array(z.object({ runId: id, dealId: id })).min(1).max(200) });

/** "Paid": records the checked invoices as paid after the person paid them in their bank. */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  return Response.json(await markPaid(ws.workspace.id, parsed.data.items, ws.user.email));
}
