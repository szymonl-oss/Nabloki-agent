import { requireWorkspace } from "@/lib/auth/access";
import { accessFor, billingEnabled, billingOf, PLANS } from "@/lib/billing";
import { priceFor } from "@/lib/billing/stripe";
import { listClients } from "@/lib/workspace";

/** The agency's plan, trial and limits (never Stripe secrets). */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const clients = (await listClients(ws.workspace.id)).length;
  if (!billingEnabled()) return Response.json({ enabled: false, access: accessFor(null), clients }, { headers: { "Cache-Control": "no-store" } });
  const billing = await billingOf(ws.workspace);
  const access = accessFor(billing);
  return Response.json(
    {
      enabled: true,
      access: { ...access, clientLimit: Number.isFinite(access.clientLimit) ? access.clientLimit : null },
      billing: { plan: billing.plan, status: billing.status, trialEndsAt: billing.trialEndsAt, currentPeriodEnd: billing.currentPeriodEnd, hasCustomer: Boolean(billing.stripeCustomerId) },
      prices: Object.fromEntries(PLANS.map((p) => [p, { month: Boolean(priceFor(p, "month")), year: Boolean(priceFor(p, "year")) }])),
      clients,
      owner: ws.user.workspaceRole === "owner",
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
