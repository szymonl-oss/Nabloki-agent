// Larger companies: some decisions need a particular person too. Agreements go past the
// legal team; terms above an amount go past a manager. Pure. The designated person's click
// sends it; anyone else's click is recorded as a first approval and the card says who's left.
import { convert } from "./markets";
import type { Deal, OutreachSettings } from "./outreach/schemas";

export type Approval = { by: string; at: string };

/** The agreed fee is above the amount that needs a manager's approval. */
export function spendNeedsApproval(s: Pick<OutreachSettings, "approvals">, deal: Pick<Deal, "proposedRate" | "agreedRate">) {
  const rule = s.approvals?.spend;
  const fee = deal.proposedRate ?? deal.agreedRate;
  if (!rule || !fee) return false;
  const amount = fee.currency === rule.currency ? fee.amount : convert(fee.amount, fee.currency, rule.currency);
  return amount === null ? true : amount > rule.above;
}

/** Who still has to approve this (null: nobody, it can go). */
export function stillWaitingFor(required: string | null | undefined, approvals: Approval[] | undefined, actor?: string) {
  if (!required) return null;
  const done = [...(approvals ?? []).map((a) => a.by), ...(actor ? [actor] : [])].some((by) => by.toLowerCase() === required.toLowerCase());
  return done ? null : required;
}

export const contractApprover = (s: Pick<OutreachSettings, "approvals">) => s.approvals?.contract ?? null;
export const spendApprover = (s: Pick<OutreachSettings, "approvals">, deal: Pick<Deal, "proposedRate" | "agreedRate">) => (spendNeedsApproval(s, deal) ? s.approvals!.spend!.by : null);
