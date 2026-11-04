import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { requireWorkspace } from "@/lib/auth/access";
import { AGENCY_PLANS, billingEnabled, billingOf, PLANS } from "@/lib/billing";
import { workspaceKind } from "@/lib/workspace";
import { createCheckout, priceFor } from "@/lib/billing/stripe";

const schema = z.object({ plan: z.enum(PLANS), interval: z.enum(["month", "year"]).default("month"), locale: contentLocale() });

/** Starts Stripe Checkout for a plan (owners only). */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  if (!billingEnabled()) return Response.json({ error: "billing_disabled" }, { status: 409 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  // A brand buys the Brand plan; an agency one of the agency plans.
  // A company with several brands can take a larger plan (more brands in one account).
  const allowed: readonly string[] = workspaceKind(ws.workspace) === "brand" ? ["brand", ...AGENCY_PLANS] : AGENCY_PLANS;
  if (!allowed.includes(parsed.data.plan)) return Response.json({ error: "invalid_input" }, { status: 400 });
  const price = priceFor(parsed.data.plan, parsed.data.interval);
  if (!price) return Response.json({ error: "price_not_configured" }, { status: 409 });
  const billing = await billingOf(ws.workspace);
  const origin = new URL(request.url).origin;
  const trialEnd = Date.parse(billing.trialEndsAt) - Date.now() > 48 * 3600 * 1000 && billing.status === "trialing" ? Math.floor(Date.parse(billing.trialEndsAt) / 1000) : null;
  try {
    const session = await createCheckout({
      workspaceId: ws.workspace.id,
      price,
      customerId: billing.stripeCustomerId,
      email: ws.user.email,
      successUrl: `${origin}/${parsed.data.locale}/app/billing?checkout=success`,
      cancelUrl: `${origin}/${parsed.data.locale}/app/billing?checkout=cancelled`,
      trialEnd,
    });
    return Response.json({ url: session.url });
  } catch (err) {
    console.error("stripe checkout failed", err);
    return Response.json({ error: "stripe_error" }, { status: 502 });
  }
}
