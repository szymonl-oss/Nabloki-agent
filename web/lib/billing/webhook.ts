// What Stripe tells us about subscriptions, applied to the agency's billing.
import { kvList } from "../kv";
import { getWorkspace, updateWorkspace, type Workspace } from "../workspace";
import { billingOf, type Billing } from "./index";
import { planForPrice } from "./stripe";

type StripeObject = Record<string, unknown> & {
  id?: string;
  customer?: string;
  subscription?: string;
  client_reference_id?: string;
  metadata?: Record<string, string>;
  status?: string;
  current_period_end?: number;
  items?: { data?: { price?: { id?: string }; current_period_end?: number }[] };
};
export type StripeEvent = { id: string; type: string; data: { object: StripeObject } };

async function workspaceFor(obj: StripeObject): Promise<Workspace | null> {
  const id = obj.metadata?.workspaceId ?? obj.client_reference_id;
  if (id) return getWorkspace(id);
  if (!obj.customer) return null;
  return (await kvList<Workspace>("workspaces")).find((w) => w.billing?.stripeCustomerId === obj.customer) ?? null;
}

const STATUS: Record<string, Billing["status"]> = {
  active: "active",
  trialing: "active", // subscribed, first charge when the agency's trial ends
  past_due: "past_due",
  unpaid: "past_due",
  canceled: "canceled",
  incomplete_expired: "canceled",
};

export async function applyStripeEvent(event: StripeEvent) {
  const obj = event.data.object;
  const ws = await workspaceFor(obj);
  if (!ws) return false;
  const billing = { ...(await billingOf(ws)) };
  const now = new Date().toISOString();

  switch (event.type) {
    case "checkout.session.completed":
      billing.stripeCustomerId = obj.customer ?? billing.stripeCustomerId;
      billing.stripeSubscriptionId = obj.subscription ?? billing.stripeSubscriptionId;
      break;
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const status = event.type === "customer.subscription.deleted" ? "canceled" : STATUS[obj.status ?? ""];
      if (!status) return false; // incomplete: wait for the next update
      const item = obj.items?.data?.[0];
      billing.plan = planForPrice(item?.price?.id) ?? (billing.plan === "trial" ? "agency" : billing.plan);
      billing.status = status;
      billing.pastDueSince = status === "past_due" ? (billing.pastDueSince ?? now) : null;
      billing.stripeCustomerId = obj.customer ?? billing.stripeCustomerId;
      billing.stripeSubscriptionId = obj.id ?? billing.stripeSubscriptionId;
      const end = item?.current_period_end ?? obj.current_period_end;
      billing.currentPeriodEnd = end ? new Date(end * 1000).toISOString() : billing.currentPeriodEnd;
      break;
    }
    case "invoice.payment_failed":
      billing.status = "past_due";
      billing.pastDueSince ??= now;
      break;
    case "invoice.paid":
      if (billing.status === "past_due") billing.status = "active";
      billing.pastDueSince = null;
      break;
    default:
      return false;
  }
  await updateWorkspace(ws.id, { billing });
  return true;
}
