// What the supervising person can do. Every action is applied to the stored run.
import { contractApprover, spendApprover, stillWaitingFor } from "../approvals";
import { afterApproval } from "../collabTypes";
import { randomUUID } from "node:crypto";
import type { Run } from "../agent/schemas";
import { kvDelete, kvGet, kvSet } from "../kv";
import { getRun, updateRun } from "../store";
import { portalFooterFor } from "../portal";
import { sendToClient } from "../production/clientReview";
import { composeBody } from "./policy";
import { newMessage, replySubject } from "./state";
import type { Deal, Message, Outreach, OutreachEvent, OutreachSettings } from "./schemas";

export type OutreachAction =
  | { action: "approve"; messageId: string }
  | { action: "cancel"; messageId: string }
  | { action: "send_now"; messageId: string }
  | { action: "edit"; messageId: string; subject: string; body: string }
  | { action: "resolve"; dealId: string; decision: "send" | "close"; body?: string; agreed?: boolean; remember?: boolean; draft?: string }
  | { action: "stop_deal"; dealId: string }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "settings"; settings: OutreachSettings }
  // producer (stage 3)
  | { action: "approve_contract"; dealId: string; text?: string }
  | { action: "mark_shipped"; dealId: string }
  | { action: "ship_label"; dealId: string }
  | { action: "approve_content"; dealId: string; feedback?: string }
  | { action: "request_changes"; dealId: string; feedback: string }
  | { action: "clear_task"; dealId: string }
  | { action: "mark_paid"; dealId: string }
  // team (stage C+): who looks after the deal, internal notes
  | { action: "assign"; dealId: string; assignee: string | null }
  | { action: "note"; dealId: string; text: string }
  // the agent's proposals the person decides on
  | { action: "accept_replacement"; forDealId: string }
  | { action: "reject_replacement"; forDealId: string }
  | { action: "find_more"; campaignId: string }
  | { action: "dismiss_more"; campaignId: string }
  | { action: "ack_next_steps"; seen: number }
  | { action: "repeat_best"; seen: number }
  | { action: "dismiss_proposal"; key: string };

export class ActionError extends Error {}

const push = (o: Outreach, e: Omit<OutreachEvent, "at">) => o.events.push({ ...e, at: new Date().toISOString() });

function findMessage(o: Outreach, messageId: string): { deal: Deal; message: Message } {
  for (const deal of o.deals) {
    const message = deal.messages.find((m) => m.id === messageId);
    if (message) return { deal, message };
  }
  throw new ActionError("message_not_found");
}

/** Keeps the agent's text and the person's version, so the agent can learn the house style. */
function recordEdit(o: Outreach, kind: Message["kind"], before: string, after: string, at: string) {
  o.edits = [...(o.edits ?? []), { at, kind, before: before.slice(0, 3000), after: after.slice(0, 3000), learned: false }].slice(-30);
}

/** How long a person can undo a decision; the message waits that long before it's sent. */
export const undoMs = () => Number(process.env.NABLOKI_UNDO_MS ?? 10_000);

/** The collaborations an action changes, so they can be put back as they were. */
export function dealsTouched(r: Run, a: OutreachAction): string[] {
  if ("dealId" in a && a.dealId) return [a.dealId];
  if ("messageId" in a) {
    const d = r.outreach?.deals.find((x) => x.messages.some((m) => m.id === a.messageId));
    return d ? [d.id] : [];
  }
  return [];
}

type UndoRecord = { runId: string; at: string; by: string; deals: Record<string, Deal> };

/** Remembers the collaborations as they were before a person's decision. Returns the token for "Undo". */
export async function rememberForUndo(run: Run, dealIds: string[], by: string) {
  const deals = Object.fromEntries((run.outreach?.deals ?? []).filter((d) => dealIds.includes(d.id)).map((d) => [d.id, structuredClone(d)]));
  if (!Object.keys(deals).length) return null;
  const token = randomUUID();
  await kvSet<UndoRecord>("undo", token, { runId: run.id, at: new Date().toISOString(), by, deals });
  return token;
}

/**
 * "Undo": puts the collaborations back as they were, unless something already left in the
 * meantime (a sent email can't be unsent). Only the person who decided can undo, within the window.
 */
export async function undoDecision(runId: string, token: string, by: string): Promise<{ restored: number; tooLate: number }> {
  const rec = await kvGet<UndoRecord>("undo", token);
  if (!rec || rec.runId !== runId || rec.by !== by) throw new ActionError("not_found");
  if (Date.now() - Date.parse(rec.at) > undoMs() + 5_000) throw new ActionError("too_late");
  await kvDelete("undo", token);
  let restored = 0;
  let tooLate = 0;
  await updateRun(runId, (r) => {
    const o = r.outreach;
    if (!o) return;
    for (const [dealId, before] of Object.entries(rec.deals)) {
      const i = o.deals.findIndex((d) => d.id === dealId);
      if (i < 0) continue;
      const sentBefore = new Set(before.messages.filter((m) => m.status === "sent").map((m) => m.id));
      if (o.deals[i].messages.some((m) => m.status === "sent" && !sentBefore.has(m.id))) {
        tooLate++;
        continue;
      }
      o.deals[i] = before;
      restored++;
      push(o, { kind: "person_action", dealId, detail: "undo", by });
    }
  });
  return { restored, tooLate };
}

const pending = (m: Message) => m.status === "scheduled" || m.status === "awaiting_approval";

/** Applies a person's action. `actor` (their email) goes into the deal's history. */
export async function applyAction(runId: string, a: OutreachAction, actor?: string, opts: { clientApproval?: boolean; portalFooter?: string | null; batch?: string } = {}): Promise<Run> {
  let failure: string | null = null;
  // The agreement email carries the creator's portal link (computed before the locked update).
  if (a.action === "approve_contract" && opts.portalFooter === undefined) {
    const current = await getRun(runId);
    const deal = current?.outreach?.deals.find((d) => d.id === a.dealId);
    opts = { ...opts, portalFooter: current && deal ? await portalFooterFor(current, deal) : null };
  }
  const run = await updateRun(runId, (r) => {
    try {
      const before = new Map((r.outreach?.deals ?? []).flatMap((d) => d.messages.map((m) => [m.id, `${m.status}|${m.body}`] as const)));
      apply(r, a, actor, opts);
      // Every message a person wrote, edited or approved is theirs: the agent's pre-send check doesn't hold it again.
      for (const d of r.outreach?.deals ?? []) {
        for (const m of d.messages) {
          if (m.direction === "out" && (m.status === "scheduled" || m.status === "awaiting_approval") && before.get(m.id) !== `${m.status}|${m.body}`) {
            m.approvedBy = actor ?? "person";
            delete m.heldFor;
            // A short pause before a person's message leaves, so "Undo" can still stop it.
            const grace = Date.now() + undoMs();
            if (actor && m.status === "scheduled" && (!m.sendAt || Date.parse(m.sendAt) < grace)) m.sendAt = new Date(grace).toISOString();
          }
        }
      }
      if (actor && r.outreach) {
        const dealId = "dealId" in a ? a.dealId : "messageId" in a ? r.outreach.deals.find((d) => d.messages.some((m) => m.id === a.messageId))?.id : undefined;
        push(r.outreach, { kind: "person_action", dealId, detail: a.action, by: actor, ...(opts.batch ? { batch: opts.batch } : {}) });
      }
    } catch (err) {
      failure = err instanceof ActionError ? err.message : "unexpected";
    }
  });
  if (failure) throw new ActionError(failure);
  // A person paid this account: next time a different one on an invoice gets flagged.
  if (a.action === "mark_paid" && run.workspaceId) {
    const deal = run.outreach?.deals.find((d) => d.id === a.dealId);
    const account = deal?.production?.results?.invoice.reading?.account;
    if (deal && account) await (await import("../invoices")).rememberPayee(run.workspaceId, deal.email ?? deal.creatorId, account);
  }
  // An accepted replacement joins the conversations like any creator handed over by a person.
  if (a.action === "accept_replacement") {
    const rep = run.outreach?.replacements?.find((x) => x.forDealId === a.forDealId);
    if (rep?.creatorId) {
      const { startOutreach } = await import("./runner");
      try {
        return await startOutreach(runId, [rep.creatorId], run.outreach!.settings);
      } catch (err) {
        await updateRun(runId, (r) => {
          const x = r.outreach?.replacements?.find((y) => y.forDealId === a.forDealId);
          if (x) x.status = "proposed";
        });
        throw new ActionError(err instanceof Error ? err.message : "unexpected");
      }
    }
  }
  if (a.action === "repeat_best") return repeatBest(run);
  return run;
}

/** "Repeat with the best": a new campaign for the same brand, with the proven creators already liked. */
async function repeatBest(run: Run): Promise<Run> {
  const { createNewRun, fillGaps } = await import("../agent/pipeline");
  const { repeatBrief, repeatPlan, withSeeds } = await import("../learning");
  const plan = repeatPlan(run);
  const seeds = plan.best.map((d) => run.creators.find((c) => c.id === d.creatorId)).filter((c): c is NonNullable<typeof c> => Boolean(c));
  const next = await createNewRun({ url: run.input.url, brief: repeatBrief(run, plan), locale: run.locale, ownerId: run.ownerId, workspaceId: run.workspaceId, clientId: run.clientId });
  const work = () => fillGaps(next.id).then(() => updateRun(next.id, (r) => withSeeds(r, seeds, () => randomUUID().replace(/-/g, "").slice(0, 12))));
  try {
    const { after } = await import("next/server");
    after(work);
  } catch {
    void work().catch((err) => console.error("[nabloki] repeat campaign", err));
  }
  return updateRun(run.id, (r) => {
    r.outreach!.repeatedRunId = next.id;
  });
}

function apply(r: Run, a: OutreachAction, actor?: string, opts: { clientApproval?: boolean; portalFooter?: string | null } = {}) {
  const o = r.outreach;
  if (!o) throw new ActionError("no_outreach");
  const nowIso = new Date().toISOString();

  switch (a.action) {
    case "pause":
      o.paused = true;
      push(o, { kind: "paused" });
      return;
    case "resume":
      o.paused = false;
      push(o, { kind: "resumed" });
      return;
    case "settings":
      o.settings = a.settings;
      return;

    case "approve":
    case "send_now": {
      const { deal, message } = findMessage(o, a.messageId);
      if (!pending(message)) throw new ActionError("not_pending");
      message.status = "scheduled";
      message.sendAt = nowIso;
      push(o, { kind: "approved", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "edit": {
      const { message } = findMessage(o, a.messageId);
      if (!pending(message) && message.status !== "manual") throw new ActionError("not_pending");
      if (message.direction === "out" && message.body.trim() !== a.body.trim()) {
        recordEdit(o, message.kind, message.body, a.body, nowIso);
        message.edited = true;
      }
      message.subject = a.subject;
      message.body = a.body;
      return;
    }

    case "cancel": {
      const { deal, message } = findMessage(o, a.messageId);
      if (!pending(message)) throw new ActionError("not_pending");
      message.status = "cancelled";
      if (message.kind === "first") {
        // Vetoing the first email means: don't contact this creator.
        deal.status = "stopped";
      } else if (message.kind === "followup") {
        deal.followUpsSent += 1; // skip this follow-up and move on
      } else if (message.kind === "reply") {
        deal.status = "needs_you";
        deal.escalation = {
          reason: "model_unsure",
          summary: [...deal.messages].reverse().find((m) => m.direction === "in")?.body.slice(0, 200) ?? "",
          recommendation: r.locale === "pl" ? "Odpowiedź agenta została wstrzymana. Napisz własną albo zakończ rozmowę." : "You stopped the agent's reply. Write your own or close the conversation.",
          suggestedReply: message.body,
        };
      }
      push(o, { kind: "vetoed", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "resolve": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      if (!deal) throw new ActionError("deal_not_found");
      if (a.decision === "close") {
        deal.status = "stopped";
        deal.escalation = null;
        deal.messages.forEach((m) => pending(m) && (m.status = "cancelled"));
        push(o, { kind: "resolved", dealId: deal.id, detail: deal.creatorName });
        return;
      }
      const text = (a.body ?? deal.escalation?.suggestedReply ?? "").trim();
      if (!text) throw new ActionError("empty_reply");
      // "Remember this answer": the next creator asking the same gets it from the agent (still approved by a person).
      if (a.remember) {
        const asked = [...deal.messages].reverse().find((m) => m.direction === "in")?.body ?? "";
        const q = (deal.escalation?.summary || asked).replace(/\s+/g, " ").trim().slice(0, 300);
        if (q) o.settings.faq = [{ q, a: text.slice(0, 1500) }, ...(o.settings.faq ?? []).filter((f) => f.q !== q)].slice(0, 30);
      }
      if (!deal.email) throw new ActionError("no_email");
      // Terms above the amount set by the company also need the designated manager: other people's clicks are recorded first.
      if (a.agreed) {
        const waiting = stillWaitingFor(spendApprover(o.settings, deal), deal.termsApprovals, actor);
        if (waiting) {
          if (actor && !(deal.termsApprovals ?? []).some((x) => x.by === actor)) deal.termsApprovals = [...(deal.termsApprovals ?? []), { by: actor, at: nowIso }];
          push(o, { kind: "approval_recorded", dealId: deal.id, detail: `${deal.creatorName}: ${waiting}`, by: actor });
          return;
        }
      }
      const lastInbound = [...deal.messages].reverse().find((m) => m.direction === "in" && m.messageId);
      const lastSubject = lastInbound?.subject ?? deal.messages.find((m) => m.kind === "first")?.subject ?? "";
      // The text the agent proposed (its reply, or one of the ready variants) against what the person sends.
      const drafted = (a.draft ?? deal.escalation?.suggestedReply)?.trim();
      const edited = Boolean(drafted && a.body !== undefined && a.body.trim() !== drafted);
      if (edited) recordEdit(o, "reply", drafted!, text, nowIso);
      // The person wrote or approved this reply, so it goes out right away.
      deal.messages.push({
        ...(edited ? { edited: true } : {}),
        id: randomUUID().replace(/-/g, "").slice(0, 12),
        direction: "out",
        kind: "reply",
        subject: lastSubject.toLowerCase().startsWith("re:") ? lastSubject : `Re: ${lastSubject}`,
        // A failed message already has its signature; anything else gets one added.
        body: deal.escalation?.reason === "send_failed" && !a.body ? text : composeBody(text, o.settings, null),
        createdAt: nowIso,
        sendAt: nowIso,
        sentAt: null,
        status: "scheduled",
        messageId: null,
        error: null,
      });
      if (a.agreed) {
        deal.status = "agreed";
        deal.agreedRate ??= deal.proposedRate;
      } else {
        deal.status = "replied";
      }
      deal.escalation = null;
      push(o, { kind: "resolved", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "approve_contract": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      const p = deal?.production;
      if (!deal || !p?.contract || p.contract.status !== "draft") throw new ActionError("no_contract");
      if (a.text?.trim()) p.contract.text = a.text.trim();
      // The legal team (or whoever the company named) must also approve: until they do, a click is recorded only.
      const waiting = stillWaitingFor(contractApprover(o.settings), p.contract.approvals, actor);
      if (waiting) {
        if (actor && !(p.contract.approvals ?? []).some((x) => x.by === actor)) p.contract.approvals = [...(p.contract.approvals ?? []), { by: actor, at: nowIso }];
        push(o, { kind: "approval_recorded", dealId: deal.id, detail: `${deal.creatorName}: ${waiting}`, by: actor });
        return;
      }
      const pl = deal.language === "pl";
      const intro = pl
        ? "Przesyłam umowę do naszej współpracy. Jeśli wszystko się zgadza, odpisz proszę jednym słowem: AKCEPTUJĘ (albo zaakceptuj ją w swoim panelu współpracy, link poniżej)."
        : "Here's the agreement for our collaboration. If everything looks right, please reply with: I ACCEPT (or accept it in your collaboration hub, link below).";
      deal.messages.push(
        newMessage({ direction: "out", kind: "contract", subject: replySubject(deal), body: composeBody(`${intro}

${p.contract.text}`, o.settings, opts.portalFooter ?? null), status: "scheduled", sendAt: nowIso }),
      );
      p.contract.status = "sent";
      if (p.task?.kind === "approve_contract") p.task = null;
      push(o, { kind: "contract_sent", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "mark_shipped": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      const p = deal?.production;
      if (!deal || !p) throw new ActionError("no_production");
      p.shipping.status = "shipped";
      if (p.task?.kind === "ship_manually" || p.task?.kind === "ship_label") p.task = null;
      push(o, { kind: "shipped", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "ship_label": {
      // The label (it costs money) is bought by the next tick once the undo window has passed.
      const deal = o.deals.find((d) => d.id === a.dealId);
      const p = deal?.production;
      if (!deal || !p || p.shipping.status !== "quoted" || !p.shipping.quote) throw new ActionError("no_quote");
      p.shipping.status = "approved";
      p.shipping.approvedAt = nowIso;
      p.shipping.approvedBy = actor ?? null;
      if (p.task?.kind === "ship_label") p.task = null;
      return;
    }

    case "approve_content":
    case "request_changes": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      const p = deal?.production;
      if (!deal || !p) throw new ActionError("no_production");
      const approve = a.action === "approve_content";
      const fallback = deal.language === "pl"
        ? approve ? "Wygląda świetnie, zatwierdzamy! Możesz publikować zgodnie z planem." : ""
        : approve ? "Looks great, approved! Go ahead and publish as planned." : "";
      const text = (a.feedback ?? fallback).trim();
      if (!text) throw new ActionError("empty_reply");
      // The client approves the draft first; the creator hears back after that.
      const last = p.reviews.at(-1);
      if (approve && opts.clientApproval && last) {
        last.verdict = "approve";
        sendToClient(p, last.submission, text, nowIso);
        push(o, { kind: "client_review_requested", dealId: deal.id, detail: deal.creatorName });
        return;
      }
      deal.messages.push(newMessage({ direction: "out", kind: "feedback", subject: replySubject(deal), body: composeBody(text, o.settings, null), status: "scheduled", sendAt: nowIso }));
      if (last) last.verdict = approve ? "approve" : "changes";
      if (approve) afterApproval(p, o.settings);
      p.task = null;
      push(o, { kind: approve ? "content_approved" : "changes_requested", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "mark_paid": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      const r = deal?.production?.results;
      if (!deal || !r) throw new ActionError("no_results");
      r.invoice.status = "paid";
      if (deal.production!.task?.kind === "pay_invoice") deal.production!.task = null;
      push(o, { kind: "paid", dealId: deal.id, detail: deal.creatorName });
      return;
    }

    case "assign": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      if (!deal) throw new ActionError("deal_not_found");
      deal.assignee = a.assignee;
      return;
    }

    case "note": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      if (!deal) throw new ActionError("deal_not_found");
      deal.notes = [...(deal.notes ?? []), { id: randomUUID().slice(0, 12), by: actor ?? "", at: nowIso, text: a.text.trim() }].slice(-100);
      return;
    }

    case "clear_task": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      if (!deal?.production) throw new ActionError("no_production");
      deal.production.task = null;
      return;
    }

    case "accept_replacement":
    case "reject_replacement": {
      const rep = o.replacements?.find((x) => x.forDealId === a.forDealId && x.status === "proposed");
      if (!rep) throw new ActionError("not_pending");
      rep.status = a.action === "accept_replacement" ? "accepted" : "rejected";
      rep.at = nowIso;
      return;
    }

    case "find_more":
    case "dismiss_more": {
      o.moreRequests ??= [];
      if (o.moreRequests.some((m) => m.campaignId === a.campaignId)) throw new ActionError("not_pending");
      o.moreRequests.push({ campaignId: a.campaignId, status: a.action === "find_more" ? "requested" : "dismissed", at: nowIso, by: actor });
      return;
    }

    case "dismiss_proposal":
      o.dismissedProposals = [...new Set([...(o.dismissedProposals ?? []), a.key])].slice(-100);
      return;

    case "ack_next_steps":
      o.nextStepsSeen = a.seen;
      return;

    case "repeat_best":
      // The new campaign itself is created after this update (applyAction), once.
      if (o.repeatedRunId) throw new ActionError("already_repeated");
      o.nextStepsSeen = a.seen;
      return;

    case "stop_deal": {
      const deal = o.deals.find((d) => d.id === a.dealId);
      if (!deal) throw new ActionError("deal_not_found");
      deal.status = "stopped";
      deal.escalation = null;
      deal.messages.forEach((m) => pending(m) && (m.status = "cancelled"));
      push(o, { kind: "resolved", dealId: deal.id, detail: deal.creatorName });
      return;
    }
  }
}
