// What the supervising person can do. Every action is applied to the stored run.
import { randomUUID } from "node:crypto";
import type { Run } from "../agent/schemas";
import { updateRun } from "../store";
import { composeBody } from "./policy";
import type { Deal, Message, Outreach, OutreachEvent, OutreachSettings } from "./schemas";

export type OutreachAction =
  | { action: "approve"; messageId: string }
  | { action: "cancel"; messageId: string }
  | { action: "send_now"; messageId: string }
  | { action: "edit"; messageId: string; subject: string; body: string }
  | { action: "resolve"; dealId: string; decision: "send" | "close"; body?: string; agreed?: boolean }
  | { action: "stop_deal"; dealId: string }
  | { action: "pause" }
  | { action: "resume" }
  | { action: "settings"; settings: OutreachSettings };

export class ActionError extends Error {}

const push = (o: Outreach, e: Omit<OutreachEvent, "at">) => o.events.push({ ...e, at: new Date().toISOString() });

function findMessage(o: Outreach, messageId: string): { deal: Deal; message: Message } {
  for (const deal of o.deals) {
    const message = deal.messages.find((m) => m.id === messageId);
    if (message) return { deal, message };
  }
  throw new ActionError("message_not_found");
}

const pending = (m: Message) => m.status === "scheduled" || m.status === "awaiting_approval";

export async function applyAction(runId: string, a: OutreachAction): Promise<Run> {
  let failure: string | null = null;
  const run = await updateRun(runId, (r) => {
    try {
      apply(r, a);
    } catch (err) {
      failure = err instanceof ActionError ? err.message : "unexpected";
    }
  });
  if (failure) throw new ActionError(failure);
  return run;
}

function apply(r: Run, a: OutreachAction) {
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
      if (!deal.email) throw new ActionError("no_email");
      const lastInbound = [...deal.messages].reverse().find((m) => m.direction === "in");
      const lastSubject = lastInbound?.subject ?? deal.messages.find((m) => m.kind === "first")?.subject ?? "";
      // The person wrote or approved this reply, so it goes out right away.
      deal.messages.push({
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
        deal.agreedRate = deal.proposedRate;
      } else {
        deal.status = "replied";
      }
      deal.escalation = null;
      push(o, { kind: "resolved", dealId: deal.id, detail: deal.creatorName });
      return;
    }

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
