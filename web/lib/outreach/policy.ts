// The rules the agent can't talk its way around: limits, autonomy, opt-outs and
// the legal footer are enforced here in code, not in the prompt.
import { moneyIn, ownText } from "./guard";
import type { BrandProfile } from "../agent/schemas";
import type { Autonomy, Deal, DealStatus, Message, Outreach, OutreachSettings, ReplyAnalysis, Tier } from "./schemas";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const NO_RESPONSE_AFTER_DAYS = 7;
export const MAX_FOLLOW_UPS = 2;

const BASE_LIMITS_PLN: Record<Tier, number> = { nano: 600, micro: 3000, mid: 8000, macro: 25000 };
const PLN_PER: Record<string, number> = { PLN: 1, EUR: 4.3, USD: 4, GBP: 5 };

export function defaultSettings(input: { brand: BrandProfile; currency: string; locale: "pl" | "en" }): OutreachSettings {
  const rate = PLN_PER[input.currency] ?? 4;
  const round = (n: number) => Math.max(50, Math.round(n / rate / 50) * 50);
  return {
    brandName: input.brand.name,
    senderName: input.locale === "pl" ? `Zespół ${input.brand.name}` : `The ${input.brand.name} team`,
    signature: "",
    offer: "mixed",
    offerNotes: "",
    currency: input.currency,
    rateLimits: {
      nano: round(BASE_LIMITS_PLN.nano),
      micro: round(BASE_LIMITS_PLN.micro),
      mid: round(BASE_LIMITS_PLN.mid),
      macro: round(BASE_LIMITS_PLN.macro),
    },
    dailyLimit: 25,
    vetoHours: 2,
    followUpDays: [3, 7],
    // Nothing goes out without a person: every message waits for a click (packs keep that quick).
    autonomy: { first: "approve", followUp: "approve", reply: "approve" },
  };
}

/** Where a new outbound message goes, given how much autonomy the agent has for it. */
export function gate(autonomy: Autonomy, settings: OutreachSettings, now: Date, hourMs = 60 * 60 * 1000) {
  if (autonomy === "approve") return { status: "awaiting_approval" as const, sendAt: null };
  if (autonomy === "auto") return { status: "scheduled" as const, sendAt: now.toISOString() };
  return { status: "scheduled" as const, sendAt: new Date(now.getTime() + settings.vetoHours * hourMs).toISOString() };
}

/** GDPR notice + opt-out, appended to every first email and follow-up. */
export function legalFooter(language: string, source: string | null) {
  const where = source ? new URL(source).hostname.replace(/^www\./, "") : null;
  if (language === "pl") {
    return `—\nPiszę, bo Twój adres e-mail jest publicznie podany${where ? ` na ${where}` : ""}. Jeśli nie chcesz więcej wiadomości, odpisz „STOP”, a nie odezwiemy się ponownie.`;
  }
  return `—\nI'm writing because your email address is publicly listed${where ? ` on ${where}` : ""}. If you'd rather not hear from us, reply "STOP" and we won't contact you again.`;
}

export function composeBody(draftBody: string, settings: OutreachSettings, footer: string | null) {
  const signature = settings.signature.trim() || `${settings.senderName}\n${settings.brandName}`;
  return [draftBody.trim(), signature, footer].filter(Boolean).join("\n\n");
}

const OPT_OUT = /(^|\b)(stop|unsubscribe|wypisz|wypisać|nie pisz|nie piszcie|remove me|do not contact|don't contact)(\b|$)/i;

/** Opt-outs are honoured even if the model misreads them. Only the reply's own text is checked, not the quote. */
export function isOptOut(text: string) {
  return OPT_OUT.test(ownText(text).trim().slice(0, 400));
}

export type ReplyDecision = {
  status: DealStatus;
  sendReply: boolean;
  escalation: Deal["escalation"];
  agreedRate: Deal["agreedRate"];
  /** A fee read from the creator's words when the model's reading missed or understated it. */
  proposedRate?: Deal["proposedRate"];
};

export function decideReply(input: {
  analysis: ReplyAnalysis;
  inboundText: string;
  tier: Tier;
  settings: OutreachSettings;
  locale: "pl" | "en";
}): ReplyDecision {
  const { analysis, settings, tier } = input;
  const none = { escalation: null, agreedRate: null };

  if (isOptOut(input.inboundText) || analysis.classification === "opt_out") {
    return { status: "opted_out", sendReply: false, ...none };
  }
  if (analysis.classification === "declined") return { status: "declined", sendReply: false, ...none };
  if (analysis.classification === "out_of_office" || analysis.classification === "later") {
    return { status: "contacted", sendReply: false, ...none };
  }

  // Amounts are read from the creator's own words too, so a fee the model missed still reaches a person.
  const limit = settings.rateLimits[tier];
  const written = moneyIn(ownText(input.inboundText));
  const otherCurrency = written.find((m) => m.currency !== settings.currency.toUpperCase());
  if (otherCurrency && !analysis.proposedRate) return escalate("currency_mismatch", analysis, input.locale);
  const above = written.filter((m) => m.currency === settings.currency.toUpperCase() && m.amount > limit).sort((a, b) => b.amount - a.amount)[0];
  if (above && (!analysis.proposedRate || analysis.proposedRate.amount < above.amount)) {
    return { ...escalate("rate_above_limit", analysis, input.locale, limit, settings.currency), agreedRate: null, proposedRate: { amount: above.amount, currency: above.currency } };
  }

  const rate = analysis.proposedRate;
  if (rate) {
    if (rate.currency.toUpperCase() !== settings.currency.toUpperCase()) {
      return escalate("currency_mismatch", analysis, input.locale);
    }
    if (rate.amount > settings.rateLimits[tier]) {
      return escalate("rate_above_limit", analysis, input.locale, settings.rateLimits[tier], settings.currency);
    }
  }

  // Agreeing on a collaboration is always a person's call: the agent drafts the confirmation, a person sends it.
  if (analysis.classification === "accepted") return { ...escalate("agreement", analysis, input.locale), proposedRate: rate };
  if (analysis.action === "escalate" || !analysis.reply) return escalate("model_unsure", analysis, input.locale);
  if (analysis.action === "close") return { status: "declined", sendReply: false, ...none };
  return { status: "replied", sendReply: true, ...none };
}

function escalate(
  reason: NonNullable<Deal["escalation"]>["reason"],
  analysis: ReplyAnalysis,
  locale: "pl" | "en",
  limit?: number,
  currency?: string,
): ReplyDecision {
  const fallback: Record<typeof reason, [string, string]> = {
    rate_above_limit: [
      `Stawka jest powyżej Twojego limitu (${limit} ${currency}). Zdecyduj: kontroferta, podniesienie limitu albo rezygnacja.`,
      `The fee is above your limit (${limit} ${currency}). Decide: counter-offer, raise the limit or pass.`,
    ],
    currency_mismatch: ["Twórca podał stawkę w innej walucie. Sprawdź kwotę.", "The creator quoted a different currency. Check the amount."],
    unusual_terms: ["Nietypowe warunki. Sprawdź, zanim agent odpowie.", "Unusual terms. Check before the agent replies."],
    agreement: ["Twórca się zgodził. Potwierdź warunki.", "The creator agreed. Confirm the terms."],
    model_unsure: ["Agent nie jest pewien, jak odpowiedzieć.", "The agent isn't sure how to reply."],
    send_failed: ["Nie udało się wysłać wiadomości.", "The message couldn't be sent."],
  };
  return {
    status: "needs_you",
    sendReply: false,
    agreedRate: null,
    escalation: {
      reason,
      summary: analysis.summary,
      recommendation: analysis.recommendation ?? analysis.escalationReason ?? fallback[reason][locale === "pl" ? 0 : 1],
      suggestedReply: analysis.reply,
    },
  };
}

/** When the next follow-up is due, or null if none (replied, max reached, …). */
export function followUpDueAt(deal: Deal, settings: OutreachSettings, dayMs = DAY_MS): Date | null {
  if (deal.status !== "contacted" || !deal.lastOutboundAt) return null;
  if (deal.messages.some((m) => m.direction === "in")) return null;
  if (deal.followUpsSent >= MAX_FOLLOW_UPS) return null;
  if (deal.messages.some((m) => m.status === "scheduled" || m.status === "awaiting_approval")) return null;
  const firstSent = deal.messages.find((m) => m.kind === "first" && m.sentAt)?.sentAt;
  if (!firstSent) return null;
  return new Date(new Date(firstSent).getTime() + settings.followUpDays[deal.followUpsSent] * dayMs);
}

export function noResponseDue(deal: Deal, dayMs = DAY_MS) {
  return (
    deal.status === "contacted" &&
    deal.followUpsSent >= MAX_FOLLOW_UPS &&
    !deal.messages.some((m) => m.direction === "in") &&
    !deal.messages.some((m) => m.status === "scheduled" || m.status === "awaiting_approval") &&
    deal.lastOutboundAt !== null &&
    Date.now() - new Date(deal.lastOutboundAt).getTime() > NO_RESPONSE_AFTER_DAYS * dayMs
  );
}

export function sentInLastDay(outreach: Outreach, now: Date, dayMs = DAY_MS) {
  return outreach.sentLog.filter((t) => now.getTime() - new Date(t).getTime() < dayMs).length;
}

export const pendingOutbound = (deal: Deal): Message[] =>
  deal.messages.filter((m) => m.direction === "out" && (m.status === "scheduled" || m.status === "awaiting_approval"));
