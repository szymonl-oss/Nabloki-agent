import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { checkOutbound, describeFlags, highlightsIn } from "@/lib/outreach/guard";

const schema = z.object({ dealId: z.string().min(1).max(64), body: z.string().max(20000) });

/**
 * Reads a text a person edited, with the same pre-send check as the agent's messages.
 * Only information: what the person sends is their decision.
 */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/outreach/check">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const run = access.run;
  const deal = run.outreach?.deals.find((d) => d.id === parsed.data.dealId);
  if (!run.outreach || !deal) return Response.json({ error: "not_found" }, { status: 404 });
  const flags = checkOutbound({ body: parsed.data.body, kind: "reply" }, { run, deal, settings: run.outreach.settings });
  return Response.json({ flags: flags.some((f) => f.kind === "empty") ? [] : describeFlags(flags, run.locale), highlights: highlightsIn(parsed.data.body) });
}
