import { applyStripeEvent, type StripeEvent } from "@/lib/billing/webhook";
import { verifyWebhook } from "@/lib/billing/stripe";

/** Stripe → us. Only signed events are applied. */
export async function POST(request: Request) {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return Response.json({ error: "not_configured" }, { status: 404 });
  const payload = await request.text();
  if (!verifyWebhook(payload, request.headers.get("stripe-signature"), secret)) return Response.json({ error: "invalid_signature" }, { status: 400 });
  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  await applyStripeEvent(event);
  return Response.json({ received: true });
}
