// The agency's client approves creator drafts before the creator hears back (when the
// client is set up that way). The client's "changes" become a draft for the agency to
// check, never a message sent straight to the creator.
import { afterApproval } from "../collabTypes";
import type { Run } from "../agent/schemas";
import { composeBody, gate } from "../outreach/policy";
import type { Deal } from "../outreach/schemas";
import { newMessage, now, pushEvent, replySubject, timeScale } from "../outreach/state";
import { updateRun } from "../store";
import { getClient } from "../workspace";
import type { Production } from "./schemas";

export async function clientApprovalRequired(run: Pick<Run, "clientId">) {
  if (!run.clientId) return false;
  return Boolean((await getClient(run.clientId))?.requireClientContentApproval);
}

/** Parks an approved draft with the client instead of confirming it to the creator. */
export function sendToClient(p: Production, submission: string, feedbackToCreator: string, at: string) {
  p.clientReview = { status: "pending", submission, feedbackToCreator, at, comment: null, decidedAt: null };
  p.task = null;
}

export class ClientReviewError extends Error {}

export async function clientDecision(runId: string, dealId: string, decision: "approve" | "changes", comment: string | null) {
  let failure: string | null = null;
  const run = await updateRun(runId, (r) => {
    const o = r.outreach;
    const deal: Deal | undefined = o?.deals.find((d) => d.id === dealId);
    const p = deal?.production;
    if (!o || !deal || !p?.clientReview || p.clientReview.status !== "pending") {
      failure = "not_pending";
      return;
    }
    const at = now().toISOString();
    const review = p.clientReview;
    review.status = decision === "approve" ? "approved" : "changes";
    review.comment = comment?.trim() || null;
    review.decidedAt = at;
    if (decision === "approve") {
      // The agency already approved; the creator's confirmation follows the agency's reply rules.
      const g = gate(o.settings.autonomy.reply, o.settings, now(), timeScale(r).hour);
      deal.messages.push(newMessage({ direction: "out", kind: "feedback", subject: replySubject(deal), body: composeBody(review.feedbackToCreator, o.settings, null), status: g.status, sendAt: g.sendAt }));
      afterApproval(p, o.settings);
      pushEvent(o, { kind: "client_approved", dealId: deal.id, detail: deal.creatorName });
    } else {
      const pl = deal.language === "pl";
      const text = pl
        ? `Dziękujemy za szkic! Mamy jeszcze kilka uwag przed publikacją:\n\n${review.comment ?? ""}`
        : `Thanks for the draft! A few changes before it goes live:\n\n${review.comment ?? ""}`;
      // Always checked by the agency first: the client's words go to the creator only after a person approves.
      deal.messages.push(newMessage({ direction: "out", kind: "feedback", subject: replySubject(deal), body: composeBody(text, o.settings, null), status: "awaiting_approval", sendAt: null }));
      pushEvent(o, { kind: "client_changes", dealId: deal.id, detail: deal.creatorName });
    }
  });
  if (failure) throw new ClientReviewError(failure);
  return run;
}
