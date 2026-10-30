import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { benchmarksFor } from "@/lib/benchmarks";
import { defaultBudget, forecast, offerCurrency } from "@/lib/benchmarks/forecast";
import { updateRun } from "@/lib/store";

/** The budget proposal for this campaign and its forecast; `?budget=` previews another amount. */
export async function GET(request: Request, { params }: RouteContext<"/api/runs/[id]/offer">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const run = access.run;
  const asked = Number(new URL(request.url).searchParams.get("budget"));
  const budget = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 100_000_000) : (run.offer?.budget ?? defaultBudget(run));
  const currency = offerCurrency(run);
  const benchmarks = await benchmarksFor(run.workspaceId, currency);
  return Response.json({ offer: run.offer ?? null, budget, currency, forecast: forecast(run, budget, benchmarks) }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({
  budget: z.number().positive().max(100_000_000),
  currency: z.string().trim().regex(/^[A-Za-z]{3}$/).transform((c) => c.toUpperCase()),
  showToClient: z.boolean(),
});

export async function PUT(request: Request, { params }: RouteContext<"/api/runs/[id]/offer">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const run = await updateRun(id, (r) => {
    r.offer = { ...parsed.data, updatedAt: new Date().toISOString() };
  });
  const benchmarks = await benchmarksFor(run.workspaceId, run.offer!.currency);
  return Response.json({ offer: run.offer, budget: run.offer!.budget, currency: run.offer!.currency, forecast: forecast(run, run.offer!.budget, benchmarks) });
}
