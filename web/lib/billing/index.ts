// Plans by number of clients (Studio 5, Agency 20, Network unlimited), a 14-day trial
// and what happens when an agency doesn't pay. Without Stripe keys (self-hosted, demo)
// there are no limits at all.
import { getWorkspace, updateWorkspace, type Workspace } from "../workspace";

export const PLANS = ["brand", "studio", "agency", "network"] as const;
/** Plans offered to each kind of account (a brand is its own single client). */
export const AGENCY_PLANS = ["studio", "agency", "network"] as const;
export type Plan = (typeof PLANS)[number];
export type BillingStatus = "trialing" | "active" | "past_due" | "canceled";

export type Billing = {
  plan: Plan | "trial";
  status: BillingStatus;
  trialEndsAt: string;
  /** When payment started failing (for the grace period). */
  pastDueSince: string | null;
  currentPeriodEnd: string | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
};

export const CLIENT_LIMITS: Record<Plan | "trial", number> = { trial: 20, brand: 1, studio: 5, agency: 20, network: Infinity };
const DAY = 24 * 60 * 60 * 1000;
export const TRIAL_DAYS = 14;
export const GRACE_DAYS = 7;

export const billingEnabled = () => Boolean(process.env.STRIPE_SECRET_KEY);

export function newBilling(now = Date.now()): Billing {
  return { plan: "trial", status: "trialing", trialEndsAt: new Date(now + TRIAL_DAYS * DAY).toISOString(), pastDueSince: null, currentPeriodEnd: null, stripeCustomerId: null, stripeSubscriptionId: null };
}

/** An agency's billing, starting its trial the first time it's needed. */
export async function billingOf(ws: Workspace): Promise<Billing> {
  if (ws.billing) return ws.billing;
  const billing = newBilling();
  await updateWorkspace(ws.id, { billing });
  return billing;
}

export type Access = {
  enabled: boolean;
  plan: Billing["plan"] | "unlimited";
  status: BillingStatus | "unlimited";
  clientLimit: number;
  /** No new campaigns and no outgoing mail until the agency pays. */
  readOnly: boolean;
  /** Days left of the trial or of the grace period, for banners. */
  daysLeft: number | null;
  reason: "trial" | "trial_ended" | "past_due" | "canceled" | "unverified" | "suspended" | null;
};

export function accessFor(billing: Billing | null, now = Date.now()): Access {
  if (!billingEnabled() || !billing) return { enabled: false, plan: "unlimited", status: "unlimited", clientLimit: Infinity, readOnly: false, daysLeft: null, reason: null };
  const days = (iso: string) => Math.ceil((Date.parse(iso) - now) / DAY);
  const base = { enabled: true, plan: billing.plan, status: billing.status, clientLimit: CLIENT_LIMITS[billing.plan] };
  if (billing.status === "active") return { ...base, readOnly: false, daysLeft: null, reason: null };
  if (billing.status === "trialing") {
    const left = days(billing.trialEndsAt);
    if (left > 0) return { ...base, readOnly: false, daysLeft: left, reason: "trial" };
    const grace = days(new Date(Date.parse(billing.trialEndsAt) + GRACE_DAYS * DAY).toISOString());
    return { ...base, readOnly: grace <= 0, daysLeft: Math.max(grace, 0), reason: "trial_ended" };
  }
  if (billing.status === "past_due") {
    const since = billing.pastDueSince ?? new Date(now).toISOString();
    const grace = days(new Date(Date.parse(since) + GRACE_DAYS * DAY).toISOString());
    return { ...base, readOnly: grace <= 0, daysLeft: Math.max(grace, 0), reason: "past_due" };
  }
  return { ...base, readOnly: true, daysLeft: 0, reason: "canceled" };
}

export async function accessForWorkspace(workspaceId: string | undefined | null): Promise<Access> {
  const ws = workspaceId ? await getWorkspace(workspaceId) : null;
  const access = billingEnabled() && ws ? accessFor(await billingOf(ws)) : accessFor(null);
  // Account checks apply with or without billing: nothing goes out from a suspended
  // account, or before a self-registered owner has confirmed their email.
  if (ws?.suspendedAt) return { ...access, readOnly: true, daysLeft: null, reason: "suspended" };
  if (ws?.unverified) return { ...access, readOnly: true, daysLeft: null, reason: "unverified" };
  // A company account has one brand on the Brand plan (and on its trial); a larger plan
  // (Studio, Agency, Network) lets one company run several brands in one account.
  // Without payments switched on there are no plans and no limits (as "Plan & payments" says).
  if (access.enabled && ws?.kind === "brand" && !(AGENCY_PLANS as readonly string[]).includes(access.plan)) return { ...access, clientLimit: 1 };
  return access;
}

/** Brands on a trial: one campaign and at most this many creators in conversations. */
export const BRAND_TRIAL = { campaigns: 1, creators: 20 } as const;

export class PlanError extends Error {}
