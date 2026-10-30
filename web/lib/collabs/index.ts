// Every collaboration of an agency in one list: deals from all campaigns of all
// clients, each with the phase it's in, what's next and who looks after it.
import type { Run } from "../agent/schemas";
import type { Deal } from "../outreach/schemas";
import { listRunsByWorkspace } from "../store";
import { listClients } from "../workspace";

export const PHASES = ["contact", "negotiation", "contract", "product", "content", "publication", "settlement", "done"] as const;
export type Phase = (typeof PHASES)[number];

const CLOSED = ["declined", "opted_out", "no_response", "stopped"];

export function phaseOf(deal: Deal): Phase {
  if (CLOSED.includes(deal.status)) return "done";
  const p = deal.production;
  if (!p) return ["finding_contact", "manual", "ready", "contacted"].includes(deal.status) ? "contact" : "negotiation";
  if (p.stage === "details" || p.stage === "contract") return "contract";
  if (p.stage === "content") return p.shipping.status === "shipped" ? "content" : "product";
  if (p.stage === "approved") return "publication";
  const invoice = p.results?.invoice.status;
  return invoice === "paid" || invoice === "not_needed" ? "done" : "settlement";
}

export function needsDecision(deal: Deal) {
  return deal.status === "needs_you" || Boolean(deal.production?.task) || deal.messages.some((m) => m.status === "awaiting_approval");
}

/** The next date that matters for this collaboration. */
export function nextDue(deal: Deal): { kind: "draft" | "publish" | "posting"; at: string } | null {
  const p = deal.production;
  if (!p) return null;
  if (p.stage === "content" && p.draftDueAt) return { kind: "draft", at: p.draftDueAt };
  if (p.stage === "approved" && p.publishDueAt) return { kind: "publish", at: p.publishDueAt };
  if (p.postingDate && p.stage !== "published") return { kind: "posting", at: p.postingDate };
  return null;
}

export type Collaboration = {
  id: string;
  runId: string;
  clientId: string | null;
  clientName: string | null;
  campaignName: string;
  brand: string | null;
  creatorName: string;
  tier: string;
  phase: Phase;
  closed: boolean;
  status: Deal["status"];
  needsYou: boolean;
  task: string | null;
  fee: { amount: number; currency: string } | null;
  feeAgreed: boolean;
  due: ReturnType<typeof nextDue>;
  /** The next date has passed. */
  overdue: boolean;
  assignee: string | null;
  notes: number;
  updatedAt: string;
};

const lastActivity = (deal: Deal, run: Run) =>
  deal.messages.reduce((a, m) => {
    const t = m.sentAt ?? m.createdAt;
    return t > a ? t : a;
  }, run.outreach?.createdAt ?? run.createdAt);

export function collaborationsOf(run: Run, clientName: string | null, now = Date.now()): Collaboration[] {
  return (run.outreach?.deals ?? []).map((d) => ({
    id: d.id,
    runId: run.id,
    clientId: run.clientId ?? null,
    clientName,
    campaignName: run.campaigns.find((c) => c.id === d.campaignId)?.name ?? "",
    brand: run.brand?.name ?? null,
    creatorName: d.creatorName,
    tier: d.tier,
    phase: phaseOf(d),
    closed: CLOSED.includes(d.status),
    status: d.status,
    needsYou: needsDecision(d),
    task:
      d.production?.task?.kind ??
      (d.status === "needs_you" ? "escalation" : d.messages.some((m) => m.status === "awaiting_approval") ? "approve_message" : d.production?.clientReview?.status === "pending" ? "client_review" : null),
    fee: d.agreedRate ?? d.proposedRate,
    feeAgreed: Boolean(d.agreedRate),
    due: nextDue(d),
    overdue: Boolean(nextDue(d) && new Date(nextDue(d)!.at).getTime() < now),
    assignee: d.assignee ?? null,
    notes: d.notes?.length ?? 0,
    updatedAt: lastActivity(d, run),
  }));
}

export async function listCollaborations(workspaceId: string) {
  const [runs, clients] = await Promise.all([listRunsByWorkspace(workspaceId), listClients(workspaceId)]);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  return runs.flatMap((r) => collaborationsOf(r, (r.clientId && names.get(r.clientId)) || null)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
