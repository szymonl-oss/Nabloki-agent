import { requireWorkspace } from "@/lib/auth/access";
import { billingEnabled, billingOf } from "@/lib/billing";
import { createPortal } from "@/lib/billing/stripe";

/** Stripe's customer portal: payment method, invoices, plan changes, cancellation. */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  if (!billingEnabled()) return Response.json({ error: "billing_disabled" }, { status: 409 });
  const billing = await billingOf(ws.workspace);
  if (!billing.stripeCustomerId) return Response.json({ error: "no_customer" }, { status: 409 });
  const locale = new URL(request.url).searchParams.get("locale") === "en" ? "en" : "pl";
  try {
    const { url } = await createPortal(billing.stripeCustomerId, `${new URL(request.url).origin}/${locale}/app/billing`);
    return Response.json({ url });
  } catch (err) {
    console.error("stripe portal failed", err);
    return Response.json({ error: "stripe_error" }, { status: 502 });
  }
}
