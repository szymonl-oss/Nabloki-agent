// Stripe over its REST API (no SDK): Checkout for subscriptions, the customer portal
// and webhook signatures. Payment methods (card, BLIK, Przelewy24…) are set in Stripe.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Plan } from "./index";

const base = () => (process.env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/$/, "");

async function post<T>(path: string, params: Record<string, string>): Promise<T> {
  const res = await fetch(`${base()}${path}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
    signal: AbortSignal.timeout(15_000),
  });
  const json = (await res.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!res.ok) throw new Error(json.error?.message ?? `stripe ${res.status}`);
  return json;
}

export type Interval = "month" | "year";

/** Price ids come from the environment: STRIPE_PRICE_STUDIO, STRIPE_PRICE_STUDIO_YEARLY… */
export function priceFor(plan: Plan, interval: Interval) {
  return process.env[`STRIPE_PRICE_${plan.toUpperCase()}${interval === "year" ? "_YEARLY" : ""}`] ?? null;
}

export function planForPrice(priceId: string | undefined): Plan | null {
  if (!priceId) return null;
  for (const plan of ["studio", "agency", "network"] as const) {
    if (priceFor(plan, "month") === priceId || priceFor(plan, "year") === priceId) return plan;
  }
  return null;
}

export async function createCheckout(input: {
  workspaceId: string;
  price: string;
  customerId: string | null;
  email: string;
  successUrl: string;
  cancelUrl: string;
  /** Don't charge before the agency's own trial ends. */
  trialEnd: number | null;
}) {
  const params: Record<string, string> = {
    mode: "subscription",
    "line_items[0][price]": input.price,
    "line_items[0][quantity]": "1",
    client_reference_id: input.workspaceId,
    "metadata[workspaceId]": input.workspaceId,
    "subscription_data[metadata][workspaceId]": input.workspaceId,
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
    allow_promotion_codes: "true",
  };
  if (input.customerId) params.customer = input.customerId;
  else params.customer_email = input.email;
  if (input.trialEnd) params["subscription_data[trial_end]"] = String(input.trialEnd);
  return post<{ id: string; url: string }>("/v1/checkout/sessions", params);
}

export const createPortal = (customerId: string, returnUrl: string) =>
  post<{ url: string }>("/v1/billing_portal/sessions", { customer: customerId, return_url: returnUrl });

/** Checks the Stripe-Signature header (t=…,v1=…) against the raw body. */
export function verifyWebhook(payload: string, header: string | null, secret: string, now = Date.now(), toleranceSec = 300) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((kv) => kv.split("=") as [string, string]).filter((p) => p.length === 2));
  const t = Number(header.split(",").find((p) => p.startsWith("t="))?.slice(2));
  const signatures = header
    .split(",")
    .filter((p) => p.startsWith("v1="))
    .map((p) => p.slice(3));
  if (!t || !signatures.length || !parts.t) return false;
  if (Math.abs(now / 1000 - t) > toleranceSec) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex"));
  return signatures.some((s) => {
    const given = Buffer.from(s);
    return given.length === expected.length && timingSafeEqual(given, expected);
  });
}
