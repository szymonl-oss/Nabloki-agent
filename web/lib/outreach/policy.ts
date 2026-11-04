// The rules the agent can't talk its way around: limits, autonomy, opt-outs and
// the legal footer are enforced here in code, not in the prompt.
import { suggestedFor, type Reward } from "../rewards";
import { moneyIn, ownText } from "./guard";
import { convert, homeCountry, marketOf, roundMoney, type EmailLaw } from "../markets";
import type { BrandProfile } from "../agent/schemas";
import type { Autonomy, Deal, DealStatus, Message, Outreach, OutreachSettings, ReplyAnalysis, Tier } from "./schemas";

export const DAY_MS = 24 * 60 * 60 * 1000;
export const NO_RESPONSE_AFTER_DAYS = 7;
export const MAX_FOLLOW_UPS = 2;

// Default fee limits on the Polish market (PLN); other markets scale by their fee level (lib/markets).
const BASE_LIMITS_PLN: Record<Tier, number> = { nano: 600, micro: 3000, mid: 8000, macro: 25000 };

/** Rewards that are the whole payment: a dinner, access, a ticket. A fee only if the person agrees. */
const BARTER: Reward[] = ["visit", "event", "digital"];

/**
 * The fee limits the agent works within: none for a barter (a creator asking for money goes to
 * the person), and never above an even share of the campaign budget.
 */
export function fitLimits(limits: OutreachSettings["rateLimits"], opts: { reward: Reward; perCreator?: number | null; currency: string }): OutreachSettings["rateLimits"] {
  if (BARTER.includes(opts.reward)) return { nano: 0, micro: 0, mid: 0, macro: 0 };
  const cap = opts.perCreator && opts.perCreator > 0 ? roundMoney(opts.perCreator, opts.currency) : Infinity;
  return Object.fromEntries((Object.keys(limits) as Tier[]).map((t) => [t, Math.min(limits[t], cap)])) as OutreachSettings["rateLimits"];
}

const CURRENCY_WORDS: [RegExp, string][] = [
  [/^(zł|zl|pln|złotych)/i, "PLN"],
  [/^(€|eur|euro)/i, "EUR"],
  [/^(\$|usd|dolar|dollar)/i, "USD"],
  [/^(£|gbp|pound|funt)/i, "GBP"],
  [/^(chf)/i, "CHF"],
  [/^(czk|kč)/i, "CZK"],
];

/** "budżet 5000 zł", "5 tys. zł", "$2,000", "budget 3k": the campaign budget the person wrote, if any. */
export function budgetFromBrief(text: string): { amount: number; currency: string | null } | null {
  const re = /([$€£])?\s?(\d{1,3}(?:[ \u00a0.,]\d{3})+|\d+(?:[.,]\d+)?)\s?(tys\.?|tysięcy|k\b|thousand)?\s?(zł|zl|pln|złotych|eur|euro|€|usd|dolarów|dollars?|gbp|£|chf|czk|kč)?/gi;
  for (const m of text.matchAll(re)) {
    const [, pre, num, thousands, post] = m;
    const near = /bud[żz]et|budget/i.test(text.slice(Math.max(0, m.index - 25), m.index));
    const word = pre ?? post;
    if (!word && !near) continue;
    const grouped = /[ \u00a0.,]\d{3}$/.test(num) && !/[.,]\d{1,2}$/.test(num);
    let amount = Number(grouped ? num.replace(/[ \u00a0.,]/g, "") : num.replace(",", "."));
    if (thousands) amount *= 1000;
    if (!Number.isFinite(amount) || amount < 50) continue;
    const currency = word ? (CURRENCY_WORDS.find(([w]) => w.test(word))?.[1] ?? null) : null;
    return { amount, currency };
  }
  return null;
}

export function defaultSettings(input: {
  brand: BrandProfile;
  currency: string;
  locale: "pl" | "en";
  /** The whole campaign budget and how many creators share it: keeps each fee within an even share. */
  budget?: { amount: number; currency: string | null } | null;
  creators?: number;
  /** What the person answered in the chat, over the agent's guess from the business type. */
  reward?: Reward;
  goal?: import("../rewards").Goal;
}): OutreachSettings {
  const market = marketOf(input.brand.market?.country ?? homeCountry(input.currency));
  const pl = marketOf("PL").feeFactor;
  const round = (n: number) => {
    const local = convert((n * market.feeFactor) / pl, "PLN", input.currency) ?? convert(n, "PLN", "USD") ?? n;
    return roundMoney(local, input.currency);
  };
  // The agent's guess from what the business is (a parcel, a visit, access…); the person confirms it.
  const guess = suggestedFor({ businessType: input.brand.businessType ?? "physical_product" });
  const suggested = { reward: input.reward ?? guess.reward, goal: input.goal ?? guess.goal };
  const total = input.budget ? (input.budget.currency ? convert(input.budget.amount, input.budget.currency, input.currency) : input.budget.amount) : null;
  const perCreator = total && input.creators ? total / input.creators : null;
  return {
    brandName: input.brand.name,
    senderName: input.locale === "pl" ? `Zespół ${input.brand.name}` : `The ${input.brand.name} team`,
    signature: "",
    // A dinner or a ticket is the payment itself; a parcel usually comes with a fee.
    offer: BARTER.includes(suggested.reward) ? "gifting" : suggested.reward === "cash" ? "paid" : "mixed",
    offerNotes: "",
    ...suggested,
    currency: input.currency,
    rateLimits: fitLimits(
      {
        nano: round(BASE_LIMITS_PLN.nano),
        micro: round(BASE_LIMITS_PLN.micro),
        mid: round(BASE_LIMITS_PLN.mid),
        macro: round(BASE_LIMITS_PLN.macro),
      },
      { reward: suggested.reward, perCreator, currency: input.currency },
    ),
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

/**
 * Why we write and how to opt out, appended to every first email and follow-up, in the
 * creator's language. Where the law asks for it (US CAN-SPAM, Canada's CASL) the sender's
 * postal address is added too.
 */
export function legalFooter(language: string, source: string | null, opts: { law?: EmailLaw; address?: string | null } = {}) {
  const where = source ? new URL(source).hostname.replace(/^www\./, "") : null;
  const lang = language.toLowerCase().slice(0, 2);
  const T: Record<string, (w: string | null) => string> = {
    pl: (w) => `Piszę, bo Twój adres e-mail jest publicznie podany${w ? ` na ${w}` : ""}. Jeśli nie chcesz więcej wiadomości, odpisz „STOP”, a nie odezwiemy się ponownie.`,
    en: (w) => `I'm writing because your email address is publicly listed${w ? ` on ${w}` : ""}. If you'd rather not hear from us, reply "STOP" and we won't contact you again.`,
    de: (w) => `Ich schreibe Ihnen, weil Ihre E-Mail-Adresse öffentlich angegeben ist${w ? ` auf ${w}` : ""}. Wenn Sie keine weiteren Nachrichten möchten, antworten Sie mit „STOP“, und wir melden uns nicht mehr.`,
    fr: (w) => `Je vous écris car votre adresse e-mail est publiée${w ? ` sur ${w}` : ""}. Si vous ne souhaitez plus recevoir de messages, répondez « STOP » et nous ne vous recontacterons pas.`,
    es: (w) => `Te escribo porque tu correo es público${w ? ` en ${w}` : ""}. Si no quieres recibir más mensajes, responde «STOP» y no volveremos a escribirte.`,
    it: (w) => `Ti scrivo perché il tuo indirizzo e-mail è pubblico${w ? ` su ${w}` : ""}. Se non vuoi ricevere altri messaggi, rispondi «STOP» e non ti contatteremo più.`,
    pt: (w) => `Escrevo porque o seu e-mail está publicado${w ? ` em ${w}` : ""}. Se não quiser receber mais mensagens, responda "STOP" e não voltaremos a contactar.`,
    nl: (w) => `Ik schrijf je omdat je e-mailadres openbaar staat${w ? ` op ${w}` : ""}. Wil je geen berichten meer ontvangen? Antwoord dan "STOP" en we nemen geen contact meer op.`,
  };
  const text = (T[lang] ?? T.en)(where);
  const address = opts.address?.trim() && opts.law && NEEDS_ADDRESS.includes(opts.law) ? `\n${opts.address.trim()}` : "";
  return `—\n${text}${address}`;
}

const NEEDS_ADDRESS: EmailLaw[] = ["can_spam", "casl"];

export function composeBody(draftBody: string, settings: OutreachSettings, footer: string | null) {
  const signature = settings.signature.trim() || `${settings.senderName}\n${settings.brandName}`;
  return [draftBody.trim(), signature, footer].filter(Boolean).join("\n\n");
}

const OPT_OUT = /(^|\b)(stop|unsubscribe|wypisz|wypisać|nie pisz|nie piszcie|remove me|do not contact|don't contact|abmelden|keine e-mails|désabonner|desabonner|ne plus me contacter|darme de baja|dar de baja|no me escribas|cancellami|non contattarmi|descadastrar|não me contacte|afmelden)(\b|$)/i;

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
  const written = moneyIn(ownText(input.inboundText), settings.currency);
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
