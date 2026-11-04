// Everything waiting for a person, as decisions they can understand at a glance:
// what exactly they approve, where the agent got it from, and what happens after
// "yes" or "no". Built by code from the stored campaign (never written by the model),
// so the facts and consequences are always true. Pure: runs on the server and in the browser.
import { freshClientFeedback, type Creator, type Run } from "../agent/schemas";
import type { Benchmarks } from "../benchmarks";
import type { OutreachAction } from "../outreach/actions";
import { highlightsIn, ownText } from "../outreach/guard";
import { MAX_FOLLOW_UPS } from "../outreach/policy";
import type { Autonomy, Deal, Message, OutreachSettings, Tier } from "../outreach/schemas";
import { checkContent, fillTemplate } from "../production/policy";
import { buildReport } from "../results/policy";
import { clock } from "../video/clock";
import { repeatPlan } from "../learning";

const VIDEO_REASON: Record<string, [string, string]> = {
  unsupported_site: ["to link do serwisu społecznościowego, którego nie da się pobrać", "it's a social media link that can't be downloaded"],
  too_large: ["plik jest za duży", "the file is too large"],
  not_video: ["pod linkiem nie ma filmu", "there's no video behind the link"],
  cant_download: ["nie udało się pobrać pliku", "the file couldn't be downloaded"],
};
import { formatAccount, invoiceFlags } from "../invoices/check";
import { campaignRules } from "../rules";
import { missingDocs } from "../payees";
import { contractApprover, spendApprover, stillWaitingFor } from "../approvals";
import { collabIssues, collabOf, publishes, type Collab } from "../collabTypes";
import { foreign, translationOf } from "../translated";
import { usualChoice, type Habits } from "./usual";

export type DecisionKind = "message" | "agreement" | "escalation" | "contract" | "content" | "invoice" | "shipping" | "task" | "replacement" | "more_creators" | "next_steps" | "settings_proposal" | "client_feedback" | "questions";

/** One way to decide, with exactly what it does. `actions` run in order; `edit` lets the person change the text first. */
export type DecisionOption = {
  id: string;
  label: string;
  tone: "primary" | "secondary" | "danger";
  actions: OutreachAction[];
  /** The text the person can change before deciding; it replaces the field named here in the actions. */
  edit?: { field: "body" | "text" | "feedback" | "message"; initial: string; required: boolean; subject?: string };
  effects: string[];
};

export type Decision = {
  key: string;
  runId: string;
  dealId: string | null;
  kind: DecisionKind;
  /** e.g. "First email to Ola Nowak". */
  title: string;
  /** The whole decision in one sentence, built from the data: what's shown first. */
  summary: string;
  creator: { name: string; email: string | null; tier: Tier; followers: number | null } | null;
  /** What exactly is being approved: the full text. */
  body: string | null;
  bodyLabel: string | null;
  /** Amounts, dates and commitments in the text, to mark. */
  highlights: string[];
  /** The numbers that matter for this decision. */
  facts: { label: string; value: string; warn?: boolean }[];
  /** Where the agent got what it wrote. Empty sources are said out loud. */
  sources: { label: string; text: string; url?: string }[];
  /** Why the pre-send check held it, or what the code found (missing fields, other amounts…). */
  flags: string[];
  recommendation: { text: string; option: string | null } | null;
  options: DecisionOption[];
  /** The text being approved in the person's language, when the creator writes in another (null: still coming). */
  translation?: { text: string | null; note: string } | null;
  /** Opens the full context (deal card, plan…). */
  href: string;
  since: string;
  /** Blocks a creator or has a deadline: shown first and notified right away. */
  urgent: boolean;
  /** Kind of decision for the person's habits (e.g. "escalation:rate_above_limit") and its plain name. */
  habit?: string;
  habitLabel?: string;
  /** The person's answer can be remembered for the same question later (questions the agent couldn't answer). */
  canRemember?: boolean;
  /** Similar decisions that can be reviewed and approved together; null = always one by one. */
  batch: "start" | "routine" | "contracts" | "payments" | null;
};

export type DecisionOptions = {
  locale: "pl" | "en";
  /** Benchmarks of the workspace, for "typical fee" (optional). */
  benchmarks?: Benchmarks | null;
  /** The agency's client approves drafts before the creator hears back. */
  clientApproval?: boolean;
  /** What the person usually chooses per kind of decision (lib/decisions/habits). */
  habits?: Habits;
};

/** Account size in plain words instead of "tier". */
export function tierLabel(tier: Tier, pl: boolean) {
  const labels: Record<Tier, [string, string]> = {
    nano: ["nano, do 10 tys.", "nano, up to 10k"],
    micro: ["mikro, 10–100 tys.", "micro, 10k–100k"],
    mid: ["średnie, 100–500 tys.", "mid, 100k–500k"],
    macro: ["duże, ponad 500 tys.", "large, 500k+"],
  };
  return labels[tier][pl ? 0 : 1];
}

const ROUTINE: Message["kind"][] = ["followup", "reminder", "stats_request", "invoice_request", "details_request"];

const money = (amount: number, currency: string, locale: string, cents = false) => {
  try {
    return new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { style: "currency", currency, maximumFractionDigits: cents ? 2 : 0 }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
};
/** Before paying: the creator's billing details and the tax papers the two countries need (lib/payees). */
export function billingFlags(run: Run, d: Deal, pl: boolean) {
  if (!d.payee) return [pl ? "Twórca nie podał jeszcze danych do rozliczenia (osoba prywatna czy firma, kraj) w swoim panelu." : "The creator hasn't given their billing details yet (private person or company, country) in their hub."];
  return missingDocs(run.brand?.market?.country ?? "US", d.payee).map((doc) => (pl ? `Brakuje: ${doc.label.pl}. ${doc.why.pl}` : `Missing: ${doc.label.en}. ${doc.why.en}`));
}

/** One transfer for an invoice waiting to be paid: who, how much, where to, with what reference. */
export function payment(run: Run, d: Deal) {
  const inv = d.production?.results?.invoice;
  if (!inv || inv.status !== "received") return null;
  const r = inv.reading ?? null;
  const campaign = run.campaigns.find((c) => c.id === d.campaignId)?.name ?? "";
  return {
    runId: run.id,
    dealId: d.id,
    creator: d.creatorName,
    payee: r?.payee ?? d.creatorName,
    amount: inv.amount ?? d.agreedRate?.amount ?? null,
    currency: inv.currency ?? d.agreedRate?.currency ?? run.outreach?.settings.currency ?? null,
    account: r ? formatAccount(r) || null : null,
    number: r?.number ?? null,
    reference: [r?.number ? (run.locale === "pl" ? `Faktura ${r.number}` : `Invoice ${r.number}`) : null, campaign].filter(Boolean).join(", ").slice(0, 140) || d.creatorName,
    flags: [...invoiceFlags(r, d.agreedRate ?? null, run.locale === "pl"), ...billingFlags(run, d, run.locale === "pl")],
    receivedAt: [...(run.outreach?.events ?? [])].reverse().find((e) => e.kind === "invoice_received" && e.dealId === d.id)?.at ?? null,
  };
}
export type Payment = NonNullable<ReturnType<typeof payment>>;

const day = (iso: string | null | undefined, locale: string) => (iso ? new Date(iso).toLocaleDateString(locale === "pl" ? "pl-PL" : "en-GB", { day: "numeric", month: "long" }) : null);
const quote = (text: string, max = 500) => {
  const t = ownText(text).trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

function autonomyText(a: Autonomy, s: OutreachSettings, pl: boolean) {
  if (a === "approve") return pl ? "poczeka na Twoją akceptację" : "will wait for your approval";
  if (a === "veto") return pl ? `wyjdzie automatycznie po ${s.vetoHours} godz., chyba że zatrzymasz wysyłkę` : `will go out after ${s.vetoHours} h unless you stop it`;
  return pl ? "wyjdzie automatycznie od razu" : "will go out right away";
}

function typical(b: Benchmarks | null | undefined, tier: Tier, pl: boolean) {
  const t = b?.tiers.find((x) => x.tier === tier);
  if (!t || !b) return null;
  if (t.agreed && t.agreed.n >= 3) return { value: `${money(t.agreed.low, b.currency, pl ? "pl" : "en")}–${money(t.agreed.high, b.currency, pl ? "pl" : "en")}`, note: pl ? `Wasze stawki (${t.agreed.n} współprac)` : `Your fees (${t.agreed.n} collaborations)` };
  if (t.market) return { value: `${money(t.market.low, b.currency, pl ? "pl" : "en")}–${money(t.market.high, b.currency, pl ? "pl" : "en")}`, note: pl ? "Szacunek rynkowy" : "Market estimate" };
  return null;
}

function creatorOf(run: Run, deal: Deal) {
  const c = run.creators.find((x) => x.id === deal.creatorId);
  const followers = c ? Math.max(0, ...c.profiles.map((p) => p.followers ?? 0)) || null : null;
  return { creator: c ?? null, info: { name: deal.creatorName, email: deal.email, tier: deal.tier, followers } };
}

function feeFacts(run: Run, deal: Deal, o: DecisionOptions) {
  const pl = o.locale === "pl";
  const s = run.outreach!.settings;
  const facts: Decision["facts"] = [];
  const rate = deal.agreedRate ?? deal.proposedRate;
  const limit = s.rateLimits[deal.tier];
  if (rate) facts.push({ label: deal.agreedRate ? (pl ? "Uzgodniona stawka" : "Agreed fee") : pl ? "Stawka twórcy" : "Creator's fee", value: money(rate.amount, rate.currency, o.locale), warn: rate.amount > limit || rate.currency.toUpperCase() !== s.currency.toUpperCase() });
  facts.push({ label: pl ? `Twój limit (konta ${tierLabel(deal.tier, pl)})` : `Your limit (${tierLabel(deal.tier, pl)} accounts)`, value: money(limit, s.currency, o.locale) });
  const t = typical(o.benchmarks, deal.tier, pl);
  if (t) facts.push({ label: t.note, value: t.value });
  return facts;
}

function offerSource(s: OutreachSettings, pl: boolean) {
  const kind = { gifting: pl ? "produkty (barter)" : "products (gifting)", paid: pl ? "wynagrodzenie" : "paid", affiliate: pl ? "afiliacja" : "affiliate", mixed: pl ? "produkty + wynagrodzenie" : "products + fee" }[s.offer];
  return { label: pl ? "Oferta z Twoich ustawień" : "Offer from your settings", text: [kind, s.offerNotes].filter(Boolean).join(": ") };
}

function evidenceSources(c: Creator | null, deal: Deal, pl: boolean) {
  const out: Decision["sources"] = [];
  for (const e of c?.evidence.slice(0, 3) ?? []) out.push({ label: pl ? "Post twórcy, do którego nawiązuje agent" : "Creator's post the agent refers to", text: e.description, url: e.url });
  if (deal.emailSource) out.push({ label: pl ? "Skąd mamy adres e-mail" : "Where the email address comes from", text: deal.emailSource, url: /^https?:\/\//.test(deal.emailSource) ? deal.emailSource : undefined });
  return out;
}

/** What the agent knows about a creator before the first contact: checked numbers, fit and risks. */
export function dossier(c: Creator | null, pl: boolean): { facts: Decision["facts"]; sources: Decision["sources"] } {
  if (!c) return { facts: [], sources: [] };
  const loc = pl ? "pl-PL" : "en-GB";
  const verified = c.profiles.filter((p) => p.verified);
  const best = (verified.length ? verified : c.profiles).reduce<(typeof c.profiles)[number] | null>((a, p) => (!a || (p.followers ?? 0) > (a.followers ?? 0) ? p : a), null);
  const facts: Decision["facts"] = [{ label: pl ? "Dopasowanie (ocena agenta)" : "Fit (agent's score)", value: `${c.fitScore}/100` }];
  if (best?.avgViews) facts.push({ label: pl ? `Średnie wyświetlenia (${best.platform})` : `Average views (${best.platform})`, value: best.avgViews.toLocaleString(loc) });
  if (best?.engagementRate != null) facts.push({ label: pl ? "Zaangażowanie" : "Engagement", value: `${(best.engagementRate * 100).toFixed(1)}%`, warn: best.engagementRate < 0.005 });
  if (best?.lastPostAt) facts.push({ label: pl ? "Ostatni post" : "Last post", value: new Date(best.lastPostAt).toLocaleDateString(loc) });
  if (c.estimatedRate) facts.push({ label: pl ? "Szacowana stawka (agent)" : "Estimated fee (agent)", value: `${c.estimatedRate.min}–${c.estimatedRate.max} ${c.estimatedRate.currency}` });
  facts.push({
    label: pl ? "Skąd liczby" : "Where the numbers come from",
    value: { social_api: pl ? "sprawdzone w danych platformy" : "checked in the platform's data", youtube_api: pl ? "sprawdzone w YouTube API" : "checked in the YouTube API", estimate: pl ? "szacunek agenta (niesprawdzone)" : "agent's estimate (unchecked)", demo: pl ? "dane przykładowe (demo)" : "sample data (demo)" }[c.metricsSource],
    warn: c.metricsSource === "estimate",
  });
  if (c.risks.length) facts.push({ label: pl ? "Ryzyka" : "Risks", value: c.risks.join(" · "), warn: true });
  return { facts, sources: [{ label: pl ? "Dlaczego pasuje (ocena agenta)" : "Why they fit (agent's view)", text: c.whyFit }] };
}

/**
 * Ready answers to a fee above the limit, computed by code from the limit and the creator's fee:
 * a counter-offer at the limit, a lower fee plus commission (when the offer allows it), or accepting.
 */
function negotiationVariants(run: Run, d: Deal, rate: { amount: number; currency: string }, o: DecisionOptions): DecisionOption[] {
  const s = run.outreach!.settings;
  const pl = o.locale === "pl";
  const en = d.language !== "pl";
  const limit = s.rateLimits[d.tier];
  const m = (n: number) => money(n, s.currency, en ? "en" : "pl");
  const fx = (n: number) => money(n, s.currency, o.locale);
  const to = d.email ?? d.creatorName;
  const t = typical(o.benchmarks, d.tier, pl);
  const typicalNote = t ? (pl ? ` Typowo: ${t.value}.` : ` Typical: ${t.value}.`) : "";
  const out: DecisionOption[] = [];
  const counter = en
    ? `Thank you for the details! Our budget for this collaboration is ${m(limit)} per post. Would that work for you? If so, we'll send the agreement and the brief.`
    : `Dziękujemy za szczegóły! Nasz budżet na tę współpracę to ${m(limit)} za publikację. Czy taka kwota Ci odpowiada? Jeśli tak, prześlemy umowę i brief.`;
  out.push({
    id: "counter",
    label: pl ? `Kontroferta ${fx(limit)}` : `Counter-offer ${fx(limit)}`,
    tone: "secondary",
    actions: [{ action: "resolve", dealId: d.id, decision: "send", body: counter, draft: counter }],
    edit: { field: "body", initial: counter, required: true },
    effects: pl
      ? [`Wyślemy do ${to} kontrofertę ${fx(limit)} (twórca chciał ${fx(rate.amount)}).${typicalNote}`, "Jeśli twórca się zgodzi, potwierdzenie współpracy poczeka na Twoją akceptację."]
      : [`We send ${to} a counter-offer of ${fx(limit)} (the creator asked ${fx(rate.amount)}).${typicalNote}`, "If they agree, confirming the collaboration waits for your approval."],
  });
  if (s.offer === "mixed" || s.offer === "affiliate") {
    const fee = Math.max(50, Math.round((limit * 0.8) / 50) * 50);
    const mix = en
      ? `Thank you! We'd like to propose ${m(fee)} per post plus 10% of the sales made with your discount code. Would that work for you?`
      : `Dziękujemy! Proponujemy ${m(fee)} za publikację oraz 10% od sprzedaży z Twoim kodem rabatowym. Czy taki układ Ci odpowiada?`;
    out.push({
      id: "mix",
      label: pl ? `${fx(fee)} + 10% z kodu` : `${fx(fee)} + 10% commission`,
      tone: "secondary",
      actions: [{ action: "resolve", dealId: d.id, decision: "send", body: mix, draft: mix }],
      edit: { field: "body", initial: mix, required: true },
      effects: pl
        ? [`Wyślemy propozycję ${fx(fee)} za publikację i 10% od sprzedaży z kodu (koszt stały niższy o ${fx(rate.amount - fee)} niż chce twórca).`, "Prowizja liczy się tylko od sprzedaży z kodu twórcy."]
        : [`We propose ${fx(fee)} per post plus 10% of code sales (fixed cost ${fx(rate.amount - fee)} below the ask).`, "Commission is paid only on sales with the creator's code."],
    });
  }
  const accept = en
    ? `Great, ${m(rate.amount)} per post works for us. We'll send the agreement and the brief within two days.`
    : `Super, ${m(rate.amount)} za publikację nam pasuje. W ciągu dwóch dni prześlemy umowę i brief.`;
  out.push({
    id: "accept",
    label: pl ? `Przyjmij ${fx(rate.amount)}` : `Accept ${fx(rate.amount)}`,
    tone: "secondary",
    actions: [{ action: "resolve", dealId: d.id, decision: "send", body: accept, agreed: true, draft: accept }],
    edit: { field: "body", initial: accept, required: true },
    effects: pl
      ? [`Zgodzisz się na ${fx(rate.amount)}: o ${fx(rate.amount - limit)} ponad Twój limit ${fx(limit)}.${typicalNote}`, "Współpraca zostanie oznaczona jako dogadana; umowa poczeka na Twoją akceptację."]
      : [`You agree to ${fx(rate.amount)}: ${fx(rate.amount - limit)} above your limit of ${fx(limit)}.${typicalNote}`, "The collaboration is marked as agreed; the agreement waits for your approval."],
  });
  return out;
}

const lastInbound = (deal: Deal) => [...deal.messages].reverse().find((m) => m.direction === "in");

/** One sentence for a conversation that needs a person. */
function escalationSummary(d: Deal, reason: string, s: OutreachSettings, inbound: string, pl: boolean) {
  const loc = pl ? "pl" : "en";
  const rate = d.proposedRate ? money(d.proposedRate.amount, d.proposedRate.currency, loc) : null;
  const limit = money(s.rateLimits[d.tier], s.currency, loc);
  const asked = quote(inbound, 110);
  switch (reason) {
    case "agreement":
      return pl ? `${d.creatorName} zgadza się${rate ? ` na ${rate}` : " na warunki"}. Agent przygotował potwierdzenie: potwierdzasz Ty.` : `${d.creatorName} agrees${rate ? ` to ${rate}` : " to the terms"}. The agent drafted the confirmation: you confirm.`;
    case "rate_above_limit":
      return pl ? `${d.creatorName} chce ${rate ?? "więcej"}, Twój limit to ${limit}.` : `${d.creatorName} asks ${rate ?? "more"}, your limit is ${limit}.`;
    case "currency_mismatch":
      return pl ? `${d.creatorName} podał(a) stawkę w innej walucie${rate ? ` (${rate})` : ""}.` : `${d.creatorName} quoted another currency${rate ? ` (${rate})` : ""}.`;
    case "send_failed":
      return pl ? `Nie udało się wysłać wiadomości do ${d.creatorName}.` : `A message to ${d.creatorName} couldn't be sent.`;
    default:
      return pl ? `${d.creatorName} pyta o coś, czego agent nie wie: „${asked}”` : `${d.creatorName} asks something the agent doesn't know: "${asked}"`;
  }
}

/** One sentence for a message waiting to be sent. */
function messageSummary(d: Deal, m: Message, followers: number | null, inbound: string | null, verdict: string | null, held: boolean, pl: boolean) {
  const prefix = held ? (pl ? "Kontrola zatrzymała tę wiadomość. " : "The check held this message. ") : "";
  const who = `${d.creatorName}${followers ? ` (${followers.toLocaleString(pl ? "pl-PL" : "en-GB")} ${pl ? "obserwujących" : "followers"})` : ""}`;
  const kinds: Partial<Record<Message["kind"], [string, string]>> = {
    first: [`Pierwszy mail do ${who}.`, `First email to ${who}.`],
    followup: [`Follow-up do ${d.creatorName}: nie odpisał(a) na poprzedni mail.`, `Follow-up to ${d.creatorName}: no reply to the last email.`],
    reply: [`Odpowiedź agenta dla ${d.creatorName}${inbound ? ` na: „${quote(inbound, 90)}”` : ""}.`, `The agent's reply to ${d.creatorName}${inbound ? ` to: "${quote(inbound, 90)}"` : ""}.`],
    feedback: verdict === "approve" ? [`Akceptacja szkicu ${d.creatorName}: agent uznał go za gotowy.`, `Approving ${d.creatorName}'s draft: the agent found it ready.`] : [`Prośba o poprawki szkicu do ${d.creatorName}.`, `Asking ${d.creatorName} for draft changes.`],
    brief: [`Brief dla ${d.creatorName}.`, `Brief for ${d.creatorName}.`],
    details_request: [`Prośba do ${d.creatorName} o adres i datę publikacji.`, `Asking ${d.creatorName} for the address and posting date.`],
    reminder: [`Przypomnienie dla ${d.creatorName} o terminie szkicu.`, `Reminding ${d.creatorName} of the draft deadline.`],
    stats_request: [`Prośba do ${d.creatorName} o statystyki publikacji.`, `Asking ${d.creatorName} for the post's stats.`],
    invoice_request: [`Prośba do ${d.creatorName} o fakturę.`, `Asking ${d.creatorName} for an invoice.`],
    next_offer: [`Propozycja stałej współpracy dla ${d.creatorName}.`, `Long-term offer to ${d.creatorName}.`],
  };
  return prefix + (kinds[m.kind]?.[pl ? 0 : 1] ?? (pl ? `Wiadomość do ${d.creatorName}.` : `Message to ${d.creatorName}.`));
}

/** What sending a message of this kind leads to (and what stopping it does). */
function messageEffects(run: Run, deal: Deal, m: Message, pl: boolean): { yes: string[]; no: string[] } {
  const s = run.outreach!.settings;
  const to = deal.email ?? deal.creatorName;
  const yes = [pl ? `Wyślemy tę wiadomość do ${to} jako ${s.senderName}.` : `We'll send this message to ${to} as ${s.senderName}.`];
  const p = deal.production;
  let no = [pl ? "Wiadomość nie wyjdzie. Nic więcej się nie zmieni: możesz napisać własną w karcie współpracy." : "The message won't go out. Nothing else changes: you can write your own on the collaboration card."];
  switch (m.kind) {
    case "first": {
      const [a, b] = s.followUpDays;
      yes.push(pl ? `To pierwszy kontakt z ${deal.creatorName}. Jeśli nie odpisze, agent przygotuje do ${MAX_FOLLOW_UPS} follow-upów (po ${a} i ${b} dniach); każdy ${autonomyText(s.autonomy.followUp, s, pl)}.` : `This is the first contact with ${deal.creatorName}. Without a reply the agent prepares up to ${MAX_FOLLOW_UPS} follow-ups (after ${a} and ${b} days); each ${autonomyText(s.autonomy.followUp, s, pl)}.`);
      no = [pl ? `Mail nie wyjdzie, a rozmowa z ${deal.creatorName} zostanie zatrzymana: agent nie napisze do tej osoby w tej kampanii.` : `The email won't go out and the conversation with ${deal.creatorName} stops: the agent won't write to them in this campaign.`];
      break;
    }
    case "followup": {
      const left = MAX_FOLLOW_UPS - deal.followUpsSent - 1;
      yes.push(pl ? (left > 0 ? `Jeśli nadal nie odpisze, zostanie jeszcze ${left} follow-up.` : "To ostatni follow-up; bez odpowiedzi rozmowa zamknie się sama po 7 dniach.") : left > 0 ? `If there's still no reply, ${left} more follow-up remains.` : "This is the last follow-up; without a reply the conversation closes after 7 days.");
      no = [pl ? "Ten follow-up zostanie pominięty." : "This follow-up is skipped."];
      break;
    }
    case "reply":
      yes.push(pl ? `Odpowiedź trafi do wątku z twórcą; agent przeczyta jego kolejną wiadomość, a następna odpowiedź agenta ${autonomyText(s.autonomy.reply, s, pl)}.` : `The reply goes into the thread; the agent reads the creator's next message and its answer ${autonomyText(s.autonomy.reply, s, pl)}.`);
      no = [pl ? "Odpowiedź nie wyjdzie, a rozmowa wróci do Ciebie z mailem twórcy do decyzji." : "The reply won't go out and the conversation comes back to you to decide."];
      break;
    case "feedback": {
      const review = p?.reviews.at(-1);
      if (review?.verdict === "approve") yes.push(pl ? `To akceptacja szkicu: twórca może publikować${p?.publishDueAt ? ` (termin ${day(p.publishDueAt, "pl")})` : ""}.` : `This approves the draft: the creator may publish${p?.publishDueAt ? ` (due ${day(p.publishDueAt, "en")})` : ""}.`);
      else yes.push(pl ? "Twórca dostanie prośbę o poprawki; agent oceni kolejny szkic." : "The creator gets the change requests; the agent reviews the next draft.");
      break;
    }
    case "brief":
      yes.push(pl ? `Twórca dostanie brief${p?.draftDueAt ? `; szkic ma przysłać do ${day(p.draftDueAt, "pl")}` : ""}.` : `The creator gets the brief${p?.draftDueAt ? `; the draft is due ${day(p.draftDueAt, "en")}` : ""}.`);
      break;
    case "details_request":
      yes.push(pl ? "Twórca zostanie poproszony o adres i datę publikacji; potem agent przygotuje umowę, która poczeka na Twoją akceptację." : "The creator is asked for an address and posting date; then the agent drafts the agreement, which waits for your approval.");
      break;
    case "reminder":
      yes.push(pl ? "To przypomnienie o terminie szkicu." : "This is a reminder of the draft deadline.");
      break;
    case "stats_request":
      yes.push(pl ? "Liczby od twórcy trafią do raportu jako podane przez twórcę (szacunek)." : "The creator's numbers go into the report, marked as creator-reported.");
      break;
    case "invoice_request":
      yes.push(pl ? `Twórca zostanie poproszony o fakturę${deal.agreedRate ? ` na ${money(deal.agreedRate.amount, deal.agreedRate.currency, "pl")}` : ""}. Zapłata zawsze po Twoim kliknięciu.` : `The creator is asked for an invoice${deal.agreedRate ? ` for ${money(deal.agreedRate.amount, deal.agreedRate.currency, "en")}` : ""}. Payment only after your click.`);
      break;
    case "next_offer":
      yes.push(pl ? "To propozycja stałej współpracy; każdy kolejny krok (stawka, umowa) też poczeka na Ciebie." : "This proposes a long-term collaboration; every next step (fee, agreement) also waits for you.");
      break;
  }
  return { yes, no };
}

const TITLES: Partial<Record<Message["kind"], [string, string]>> = {
  first: ["Pierwszy mail", "First email"],
  followup: ["Follow-up", "Follow-up"],
  reply: ["Odpowiedź w rozmowie", "Reply in the conversation"],
  feedback: ["Ocena szkicu dla twórcy", "Draft feedback to the creator"],
  brief: ["Brief", "Brief"],
  details_request: ["Prośba o adres i datę", "Request for address and date"],
  reminder: ["Przypomnienie o terminie", "Deadline reminder"],
  stats_request: ["Prośba o statystyki", "Request for stats"],
  invoice_request: ["Prośba o fakturę", "Request for an invoice"],
  next_offer: ["Propozycja stałej współpracy", "Long-term collaboration offer"],
  contract: ["Umowa", "Agreement"],
};

/** Code checks of a draft, each with the place in the text where it was found. */
export function contentChecklist(run: Run, deal: Deal, submission: string, pl: boolean) {
  const prod = run.outreach!.settings.production;
  const facts: Decision["facts"] = [];
  if (!prod) return facts;
  if (/^\s*https?:\/\/\S+\s*$/.test(submission)) {
    facts.push({ label: pl ? "Kontrola w kodzie" : "Code check", value: pl ? "Szkic to sam link: otwórz go i sprawdź sam" : "The draft is a link only: open it and check yourself", warn: true });
    return facts;
  }
  const lower = submission.toLowerCase();
  const around = (needle: string) => {
    const i = lower.indexOf(needle.toLowerCase());
    if (i < 0) return null;
    return `„…${submission.slice(Math.max(0, i - 30), i + needle.length + 30).trim()}…”`;
  };
  // UGC goes into the brand's own ads: no ad label or code in the creator's file.
  const ugc = !publishes(run.outreach!.settings);
  const tag = prod.disclosureTags.find((t) => lower.includes(t.toLowerCase()));
  if (!ugc) facts.push({ label: pl ? "Oznaczenie reklamy" : "Ad disclosure", value: tag ? `✓ ${around(tag)}` : `✗ ${pl ? "brak" : "missing"} (${prod.disclosureTags.join(", ")})`, warn: !tag });
  else facts.push({ label: pl ? "Rodzaj" : "Kind", value: pl ? "Materiał do reklam marki (UGC): twórca go nie publikuje" : "Content for the brand's ads (UGC): the creator doesn't publish it" });
  for (const issue of collabIssues(submission, run.outreach!.settings, pl)) facts.push({ label: pl ? "Konkurs" : "Giveaway", value: issue, warn: true });
  const code = ugc ? undefined : deal.production?.discount?.code;
  if (code) facts.push({ label: pl ? "Kod rabatowy" : "Discount code", value: lower.includes(code.toLowerCase()) ? `✓ ${around(code)}` : `✗ ${pl ? "brak" : "missing"} ${code}`, warn: !lower.includes(code.toLowerCase()) });
  for (const m of prod.mustMention) facts.push({ label: pl ? "Wymagana wzmianka" : "Required mention", value: lower.includes(m.toLowerCase()) ? `✓ ${around(m)}` : `✗ ${m}`, warn: !lower.includes(m.toLowerCase()) });
  const check = checkContent({ submission, settings: ugc ? { ...prod, disclosureTags: [] } : prod, discountCode: code ?? null, avoid: run.brand?.avoid ?? [], locale: pl ? "pl" : "en", rules: campaignRules(run) });
  for (const issue of check.issues.filter((i) => /zakazany|off-limits/i.test(i))) facts.push({ label: pl ? "Do sprawdzenia" : "To check", value: issue, warn: true });
  return facts;
}

const COLLAB_LABELS: Record<Collab, [string, string]> = {
  post: ["Publikacja", "A post"],
  ugc: ["Materiał do reklam marki (UGC)", "Content for the brand's ads (UGC)"],
  ambassador: ["Stały ambasador", "Ambassador"],
  affiliate: ["Prowizja od sprzedaży", "Commission on sales"],
  event: ["Wydarzenie", "An event"],
  giveaway: ["Konkurs", "A giveaway"],
};
export const collabLabel = (c: Collab, pl: boolean) => COLLAB_LABELS[c][pl ? 0 : 1];

/** Fixed parts of the template the agreement no longer contains: the agent (or someone) changed them. */
export function contractDeviations(template: string, text: string) {
  return template
    .split(/\{\{\w+\}\}/)
    .flatMap((part) => part.split("\n"))
    .map((s) => s.trim())
    .filter((s) => s.length >= 15 && !text.includes(s));
}

function contractDecision(run: Run, deal: Deal, base: Omit<Decision, "kind" | "title" | "summary" | "body" | "bodyLabel" | "highlights" | "facts" | "sources" | "flags" | "recommendation" | "options" | "batch" | "urgent">, pl: boolean): Decision {
  const p = deal.production!;
  const s = run.outreach!.settings;
  const text = p.contract?.text ?? "";
  const flags: string[] = [];
  const blank = text.match(/\{\{\w+\}\}/g);
  if (blank) flags.push(pl ? `Niewypełnione pola: ${[...new Set(blank)].join(", ")}` : `Unfilled fields: ${[...new Set(blank)].join(", ")}`);
  if (deal.agreedRate && !text.includes(String(deal.agreedRate.amount))) flags.push(pl ? `Uzgodniona kwota ${money(deal.agreedRate.amount, deal.agreedRate.currency, "pl")} nie występuje w umowie` : `The agreed fee ${money(deal.agreedRate.amount, deal.agreedRate.currency, "en")} isn't in the agreement`);
  const deviations = s.production ? contractDeviations(s.production.contractTemplate, text) : [];
  for (const d of deviations.slice(0, 5)) flags.push(pl ? `Zmieniony fragment szablonu: „${d}”` : `Changed template text: "${d}"`);
  // Ads from the creator's account are a separate permission: never approved in a pack.
  if (s.whitelistDays) flags.push(pl ? `Umowa zawiera zgodę na reklamy z konta twórcy przez ${s.whitelistDays} dni (reklamy partnerskie, Spark Ads). Sprawdź ten punkt.` : `The agreement includes permission to run ads from the creator's account for ${s.whitelistDays} days (partnership ads, Spark Ads). Check this term.`);
  // Regulated industries: a lawyer's eye, so this agreement is never approved in a pack.
  const rules = campaignRules(run);
  const legal = rules.filter((r) => r.needsLegal);
  if (legal.length) flags.push(pl ? `Branża z ograniczeniami prawnymi (${legal.map((r) => r.label.pl).join(", ")}): pokaż umowę prawnikowi albo działowi prawnemu przed wysłaniem.` : `Regulated industry (${legal.map((r) => r.label.en).join(", ")}): show the agreement to a lawyer or legal team before sending.`);
  const facts: Decision["facts"] = [
    { label: pl ? "Wynagrodzenie" : "Fee", value: deal.agreedRate ? money(deal.agreedRate.amount, deal.agreedRate.currency, pl ? "pl" : "en") : pl ? "produkty (barter)" : "products (gifting)" },
    { label: pl ? "Szkic do" : "Draft due", value: day(p.draftDueAt, pl ? "pl" : "en") ?? "—" },
    { label: pl ? "Publikacja do" : "Publish by", value: day(p.publishDueAt, pl ? "pl" : "en") ?? "—" },
    { label: pl ? "Względem szablonu" : "Against the template", value: deviations.length ? (pl ? `${deviations.length} zmian(y)` : `${deviations.length} change(s)`) : pl ? "bez zmian, wypełnione tylko pola" : "unchanged, fields filled only", warn: deviations.length > 0 },
    ...(rules.length ? [{ label: pl ? "Zasady branży dodane do umowy" : "Industry rules added to the agreement", value: rules.map((r) => (pl ? r.label.pl : r.label.en)).join(", ") }] : []),
    ...(collabOf(s) !== "post" ? [{ label: pl ? "Rodzaj współpracy" : "Kind of collaboration", value: collabLabel(collabOf(s), pl) }] : []),
  ];
  return {
    ...base,
    kind: "contract",
    title: pl ? `Umowa z ${deal.creatorName}` : `Agreement with ${deal.creatorName}`,
    summary: pl
      ? `Umowa z ${deal.creatorName} na ${facts[0].value}: ${flags.length ? "są miejsca do sprawdzenia" : "kompletna i zgodna z szablonem"}.`
      : `Agreement with ${deal.creatorName} for ${facts[0].value}: ${flags.length ? "some parts need a look" : "complete and matching the template"}.`,
    body: text,
    bodyLabel: pl ? "Umowa do zatwierdzenia" : "Agreement to approve",
    highlights: highlightsIn(text),
    facts,
    sources: [
      { label: pl ? "Szablon umowy z Twoich ustawień" : "Agreement template from your settings", text: pl ? "Agent wypełnił pola: twórca, kontakt, kampania, formaty, terminy, wynagrodzenie, produkty, oznaczenia." : "The agent filled the fields: creator, contact, campaign, formats, dates, fee, products, disclosure." },
      ...(p.address ? [{ label: pl ? "Adres od twórcy" : "Address from the creator", text: p.address }] : []),
    ],
    flags,
    recommendation: flags.length
      ? { text: pl ? "Sprawdź oznaczone miejsca przed wysłaniem." : "Check the flagged parts before sending.", option: null }
      : { text: pl ? "Umowa jest kompletna i zgodna z szablonem: można wysłać." : "The agreement is complete and matches the template: ready to send.", option: "approve" },
    options: [
      {
        id: "approve",
        label: pl ? "Zatwierdź i wyślij umowę" : "Approve and send the agreement",
        tone: "primary",
        actions: [{ action: "approve_contract", dealId: deal.id, text }],
        edit: { field: "text", initial: text, required: true },
        effects: pl
          ? [`Umowa wyjdzie do ${deal.email ?? deal.creatorName} z linkiem do panelu twórcy.`, "Twórca akceptuje ją odpowiedzią „AKCEPTUJĘ” albo w panelu.", `Po akceptacji agent przygotuje brief; wiadomość ${autonomyText(s.autonomy.reply, s, true)}.`]
          : [`The agreement goes to ${deal.email ?? deal.creatorName} with a link to the creator's hub.`, 'The creator accepts by replying "I ACCEPT" or in the hub.', `After that the agent prepares the brief; the message ${autonomyText(s.autonomy.reply, s, false)}.`],
      },
      {
        id: "stop",
        label: pl ? "Zatrzymaj współpracę" : "Stop the collaboration",
        tone: "danger",
        actions: [{ action: "stop_deal", dealId: deal.id }],
        effects: pl ? ["Umowa nie wyjdzie, współpraca zostanie zatrzymana, a zaplanowane wiadomości anulowane."] : ["The agreement won't go out, the collaboration stops and queued messages are cancelled."],
      },
    ],
    urgent: true,
    batch: flags.length ? null : "contracts",
  };
}

/** All decisions waiting in a campaign, most urgent first. */
export function decisionsFor(run: Run, o: DecisionOptions): Decision[] {
  const pl = o.locale === "pl";
  const out: Decision[] = [];
  const href = (dealId?: string) => (dealId ? `/app/${run.id}?tab=deals&deal=${dealId}` : `/app/${run.id}`);

  const fresh = freshClientFeedback(run);
  const count = fresh.campaigns.length + fresh.creators.length;
  if (count) {
    const last = [...fresh.campaigns, ...fresh.creators].map((x) => x.clientFeedback!.at).sort().at(-1)!;
    out.push(info(run, `client:${last}`, "client_feedback", pl ? `Klient zostawił uwagi do planu (${count})` : `The client left feedback on the plan (${count})`, `/app/${run.id}?tab=client`, last));
  }
  if (run.status === "questions") out.push(info(run, "questions", "questions", pl ? "Agent ma pytania do planu kampanii" : "The agent has questions about the campaign plan", `/app/${run.id}`, run.updatedAt ?? run.createdAt));

  const o2 = run.outreach;
  if (!o2) return sort(out);
  const s = o2.settings;
  const lastEvent = (dealId: string) => [...o2.events].reverse().find((e) => e.dealId === dealId)?.at ?? run.createdAt;

  // One broken conversation never hides the others: its cards are skipped and reported.
  const dealDecisions = (d: Deal) => {
    const { creator, info: who } = creatorOf(run, d);
    const base = { key: "", runId: run.id, dealId: d.id, creator: who, href: href(d.id), since: lastEvent(d.id) };
    const inbound = lastInbound(d);

    // A conversation that needs a person: the creator accepted, asked for more, or the agent is unsure.
    if (d.status === "needs_you" && d.escalation) {
      const esc = d.escalation;
      const agreement = esc.reason === "agreement";
      const reply = esc.suggestedReply ?? "";
      const reasons: Record<string, [string, string]> = {
        agreement: ["Twórca przyjął warunki", "The creator accepted the terms"],
        rate_above_limit: ["Stawka powyżej limitu", "Fee above your limit"],
        currency_mismatch: ["Stawka w innej walucie", "Fee in another currency"],
        unusual_terms: ["Nietypowe warunki", "Unusual terms"],
        model_unsure: ["Agent nie wie, jak odpowiedzieć", "The agent isn't sure how to reply"],
        send_failed: ["Nie udało się wysłać wiadomości", "A message couldn't be sent"],
      };
      const rate = d.proposedRate;
      const sendEffects = pl ? [`Wyślemy Twoją odpowiedź do ${d.email ?? d.creatorName}.`] : [`We'll send your reply to ${d.email ?? d.creatorName}.`];
      out.push({
        ...base,
        key: `esc:${d.id}:${d.messages.length}`,
        kind: agreement ? "agreement" : "escalation",
        title: `${d.creatorName}: ${reasons[esc.reason]?.[pl ? 0 : 1] ?? esc.reason}`,
        summary: escalationSummary(d, esc.reason, s, inbound?.body ?? "", pl),
        body: reply || null,
        bodyLabel: pl ? "Odpowiedź przygotowana przez agenta" : "Reply drafted by the agent",
        highlights: highlightsIn(reply),
        facts: feeFacts(run, d, o),
        sources: [
          ...(inbound ? [{ label: pl ? "Twórca napisał" : "The creator wrote", text: quote(inbound.body) }] : []),
          ...(esc.summary ? [{ label: pl ? "Streszczenie agenta" : "Agent's summary", text: esc.summary }] : []),
          offerSource(s, pl),
        ],
        flags: [],
        recommendation: esc.recommendation ? { text: esc.recommendation, option: agreement ? "agree" : reply ? "send" : null } : null,
        options: [
          ...(d.email && agreement
            ? [
                {
                  id: "agree",
                  label: pl ? "Potwierdź współpracę i wyślij" : "Confirm the collaboration and send",
                  tone: "primary" as const,
                  actions: [{ action: "resolve", dealId: d.id, decision: "send", body: reply, agreed: true } as OutreachAction],
                  edit: { field: "body" as const, initial: reply, required: true },
                  effects: [
                    ...sendEffects,
                    pl ? `Współpraca zostanie oznaczona jako dogadana${rate ? ` za ${money(rate.amount, rate.currency, "pl")}` : ""}.` : `The collaboration is marked as agreed${rate ? ` at ${money(rate.amount, rate.currency, "en")}` : ""}.`,
                    pl ? "Agent poprosi o adres i datę, przygotuje kod rabatowy i umowę. Umowa poczeka na Twoją akceptację." : "The agent asks for the address and date, prepares the discount code and the agreement. The agreement waits for your approval.",
                  ],
                },
              ]
            : []),
          ...(d.email
            ? [
                {
                  id: "send",
                  label: agreement ? (pl ? "Wyślij bez potwierdzania" : "Send without confirming") : pl ? "Wyślij odpowiedź" : "Send the reply",
                  tone: agreement ? ("secondary" as const) : ("primary" as const),
                  actions: [{ action: "resolve", dealId: d.id, decision: "send", body: reply } as OutreachAction],
                  edit: { field: "body" as const, initial: reply, required: true },
                  effects: [...sendEffects, pl ? "Współpraca nie będzie oznaczona jako dogadana; agent poprowadzi dalej rozmowę, a każda jego kolejna odpowiedź " + autonomyText(s.autonomy.reply, s, true) + "." : "The collaboration isn't marked as agreed; the agent continues the conversation and each of its next replies " + autonomyText(s.autonomy.reply, s, false) + "."],
                },
              ]
            : []),
          ...(d.email && !agreement
            ? [
                {
                  id: "send_agree",
                  label: pl ? "Wyślij i oznacz jako dogadane" : "Send and mark as agreed",
                  tone: "secondary" as const,
                  actions: [{ action: "resolve", dealId: d.id, decision: "send", body: reply, agreed: true } as OutreachAction],
                  edit: { field: "body" as const, initial: reply, required: true },
                  effects: [...sendEffects, pl ? "Współpraca zostanie oznaczona jako dogadana; agent przygotuje umowę do Twojej akceptacji." : "The collaboration is marked as agreed; the agent prepares the agreement for your approval."],
                },
              ]
            : []),
          ...(d.email && esc.reason === "rate_above_limit" && rate ? negotiationVariants(run, d, rate, o) : []),
          {
            id: "close",
            label: pl ? "Zakończ rozmowę" : "Close the conversation",
            tone: "danger",
            actions: [{ action: "resolve", dealId: d.id, decision: "close" }],
            effects: pl ? ["Nic nie wyjdzie do twórcy. Rozmowa zostanie zakończona, a wiadomości w kolejce anulowane."] : ["Nothing goes to the creator. The conversation is closed and queued messages are cancelled."],
          },
        ],
        since: inbound?.sentAt ?? inbound?.createdAt ?? base.since,
        urgent: true,
        canRemember: esc.reason === "model_unsure" || esc.reason === "unusual_terms",
        habit: agreement ? "agreement" : `escalation:${esc.reason}`,
        habitLabel: reasons[esc.reason]?.[pl ? 0 : 1] ?? esc.reason,
        batch: null,
      });
    }

    // Messages the agent wrote that wait for a click.
    for (const m of d.messages.filter((x) => x.direction === "out" && x.status === "awaiting_approval")) {
      const fx = messageEffects(run, d, m, pl);
      const profile = m.kind === "first" ? dossier(creator, pl) : { facts: [], sources: [] };
      const sources: Decision["sources"] = m.kind === "first" ? [...profile.sources, ...evidenceSources(creator, d, pl)] : [];
      const facts: Decision["facts"] = m.kind === "first" || m.kind === "reply" ? [...profile.facts, ...feeFacts(run, d, o)] : [];
      if (inbound && m.kind !== "first") sources.unshift({ label: pl ? "Ostatnia wiadomość twórcy" : "The creator's last message", text: quote(inbound.body) });
      const review = d.production?.reviews.at(-1);
      if (m.kind === "feedback" && review) {
        sources.unshift({ label: pl ? "Szkic twórcy" : "The creator's draft", text: quote(review.submission, 1200) });
        facts.push(...contentChecklist(run, d, review.submission, pl));
      }
      if (["first", "reply", "followup", "next_offer"].includes(m.kind)) sources.push(offerSource(s, pl));
      if (!sources.length) sources.push({ label: pl ? "Źródło" : "Source", text: pl ? "Tekst z szablonu Nabloki i danych współpracy." : "Text from the Nabloki template and the collaboration data." });
      const title = TITLES[m.kind] ?? ["Wiadomość", "Message"];
      const held = Boolean(m.heldFor?.length);
      out.push({
        ...base,
        key: `msg:${m.id}`,
        kind: m.kind === "feedback" ? "content" : "message",
        title: `${title[pl ? 0 : 1]}: ${d.creatorName}`,
        summary: messageSummary(d, m, who.followers, inbound?.body ?? null, review?.verdict ?? null, held, pl),
        body: m.body,
        bodyLabel: m.subject ? `${pl ? "Temat" : "Subject"}: ${m.subject}` : null,
        highlights: highlightsIn(m.body),
        facts,
        sources,
        flags: m.heldFor ?? [],
        recommendation: held
          ? { text: pl ? "Kontrola zatrzymała tę wiadomość: przeczytaj oznaczone miejsca, popraw albo zatwierdź świadomie." : "The check held this message: read the flagged parts, edit or approve knowingly.", option: null }
          : m.kind === "feedback" && review
            ? { text: review.verdict === "approve" ? (pl ? "Agent uznał szkic za gotowy: wszystkie kontrole przeszły." : "The agent found the draft ready: all checks passed.") : pl ? `Agent prosi o poprawki: ${review.issues.join(" ")}` : `The agent asks for changes: ${review.issues.join(" ")}`, option: "approve" }
            : null,
        options: [
          {
            id: "approve",
            label: pl ? "Zatwierdź i wyślij" : "Approve and send",
            tone: "primary",
            actions: [{ action: "approve", messageId: m.id }],
            edit: { field: "message", initial: m.body, required: true, subject: m.subject },
            effects: fx.yes,
          },
          { id: "cancel", label: pl ? "Nie wysyłaj" : "Don't send", tone: "danger", actions: [{ action: "cancel", messageId: m.id }], effects: fx.no },
        ],
        since: m.createdAt,
        urgent: m.kind === "reply" || m.kind === "feedback" || m.kind === "brief",
        habit: `message:${m.kind}${held ? ":held" : ""}`,
        habitLabel: `${title[pl ? 0 : 1]}${held ? (pl ? " (zatrzymana przez kontrolę)" : " (held by the check)") : ""}`,
        batch: held ? null : m.kind === "first" ? "start" : ROUTINE.includes(m.kind) ? "routine" : null,
      });
    }

    // Production steps only a person takes.
    const p = d.production;
    const task = p?.task;
    if (!p || !task) return;
    const key = `task:${d.id}:${task.kind}:${p.reviews.length}`;
    if (task.kind === "approve_contract" && p.contract) {
      out.push(contractDecision(run, d, { ...base, key }, pl));
      return;
    }
    if (task.kind === "review_content") {
      const review = p.reviews.at(-1);
      const submission = review?.submission ?? "";
      const approveText = pl ? "Wygląda świetnie, zatwierdzamy! Możesz publikować zgodnie z planem." : "Looks great, approved! Go ahead and publish as planned.";
      const changes = review?.feedback ?? "";
      out.push({
        ...base,
        key,
        kind: "content",
        title: pl ? `Szkic do oceny: ${d.creatorName}` : `Draft to review: ${d.creatorName}`,
        summary: (() => {
          const v = review?.video;
          if (v?.watched) {
            const seen = pl ? (v.heard ? "obejrzał i wysłuchał film" : "obejrzał film (bez dźwięku)") : v.heard ? "watched and listened to the video" : "watched the video (no sound)";
            const look = v.findings.map((f) => `${clock(f.at)} ${f.issue.replace(/\.$/, "")}`).join("; ");
            return pl ? `Film od ${d.creatorName}: agent ${seen}. ${look ? `Sprawdź: ${look}.` : "Nie znalazł problemów, ale nie był pewien oceny."}` : `Video from ${d.creatorName}: the agent ${seen}. ${look ? `Check: ${look}.` : "It found no problems but wasn't sure."}`;
          }
          if (v) return pl ? `Film od ${d.creatorName}: agent nie mógł go obejrzeć (${VIDEO_REASON[v.reason ?? ""]?.[0] ?? "nie udało się pobrać"}). Obejrzyj go sam.` : `Video from ${d.creatorName}: the agent couldn't watch it (${VIDEO_REASON[v.reason ?? ""]?.[1] ?? "couldn't download it"}). Please watch it yourself.`;
          const missing = contentChecklist(run, d, submission, pl).filter((f) => f.warn).map((f) => f.label.toLowerCase());
          return pl
            ? `Szkic od ${d.creatorName}: ${missing.length ? `do sprawdzenia: ${missing.join(", ")}` : "kontrole w kodzie przeszły, agent nie był pewien oceny"}.`
            : `Draft from ${d.creatorName}: ${missing.length ? `to check: ${missing.join(", ")}` : "code checks passed, the agent wasn't sure"}.`;
        })(),
        body: submission,
        bodyLabel: pl ? "Szkic twórcy" : "The creator's draft",
        highlights: highlightsIn(submission),
        facts: contentChecklist(run, d, submission, pl),
        sources: [
          ...(review?.video?.watched
            ? [
                {
                  label: pl ? "Co agent zobaczył w filmie" : "What the agent saw in the video",
                  text: [review.video.summary ?? "", ...review.video.findings.map((f) => `${clock(f.at)}: ${f.issue}`), review.video.heard ? "" : pl ? "Dźwięku nie sprawdzono (brak usługi zamiany mowy na tekst)." : "The sound wasn't checked (no speech-to-text service)."].filter(Boolean).join("\n"),
                  url: review.video.url,
                },
              ]
            : []),
          ...(p.brief ? [{ label: pl ? "Brief wysłany twórcy" : "Brief sent to the creator", text: quote(p.brief.text, 600) }] : []),
        ],
        flags: review?.issues ?? [],
        recommendation: review?.issues.length ? { text: pl ? `Agent nie był pewien: ${review.issues.join(" ")}` : `The agent wasn't sure: ${review.issues.join(" ")}`, option: "changes" } : null,
        options: [
          {
            id: "approve",
            label: pl ? "Zatwierdź szkic" : "Approve the draft",
            tone: "primary",
            actions: [{ action: "approve_content", dealId: d.id, feedback: approveText }],
            edit: { field: "feedback", initial: approveText, required: true },
            effects: [
              ...(o.clientApproval ? [pl ? "Szkic najpierw trafi do akceptacji klienta; twórca dostanie odpowiedź po decyzji klienta." : "The draft goes to the client first; the creator hears back after the client decides."] : [pl ? `Twórca dostanie tę wiadomość i może publikować${p.publishDueAt ? ` do ${day(p.publishDueAt, "pl")}` : ""}.` : `The creator gets this message and may publish${p.publishDueAt ? ` by ${day(p.publishDueAt, "en")}` : ""}.`]),
              pl ? "Agent sam zauważy publikację i zacznie zbierać wyniki." : "The agent spots the publication and starts collecting results.",
            ],
          },
          {
            id: "changes",
            label: pl ? "Poproś o poprawki" : "Ask for changes",
            tone: "secondary",
            actions: [{ action: "request_changes", dealId: d.id, feedback: changes }],
            edit: { field: "feedback", initial: changes, required: true },
            effects: pl ? ["Twórca dostanie Twoje uwagi; agent oceni kolejny szkic."] : ["The creator gets your notes; the agent reviews the next draft."],
          },
        ],
        urgent: true,
        batch: null,
      });
      return;
    }
    if (task.kind === "pay_invoice") {
      const inv = p.results?.invoice;
      const agreed = d.agreedRate;
      const reading = inv?.reading ?? null;
      const flags = [...(reading ? invoiceFlags(reading, agreed, pl) : inv?.amount && agreed && inv.amount !== agreed.amount ? [pl ? "Kwota na fakturze różni się od uzgodnionej stawki" : "The invoice amount differs from the agreed fee"] : []), ...billingFlags(run, d, pl)];
      const differs = Boolean(inv?.amount && agreed && inv.amount !== agreed.amount);
      const pay = payment(run, d);
      out.push({
        ...base,
        key,
        kind: "invoice",
        title: pl ? `Faktura do zapłaty: ${d.creatorName}` : `Invoice to pay: ${d.creatorName}`,
        summary: pl
          ? `Faktura od ${d.creatorName}${inv?.amount ? ` na ${money(inv.amount, inv.currency ?? s.currency, o.locale, true)}` : ""}${flags.length ? ": do sprawdzenia przed zapłatą" : agreed ? ", zgodna z ustaleniami" : ""}. Zapłać w banku i oznacz.`
          : `Invoice from ${d.creatorName}${inv?.amount ? ` for ${money(inv.amount, inv.currency ?? s.currency, o.locale, true)}` : ""}${flags.length ? ": check before paying" : agreed ? ", as agreed" : ""}. Pay in your bank and mark it.`,
        body: null,
        bodyLabel: null,
        highlights: [],
        facts: [
          { label: pl ? "Kwota na fakturze" : "Invoice amount", value: inv?.amount ? money(inv.amount, inv.currency ?? s.currency, o.locale, true) : task.note || "—", warn: differs },
          ...(agreed ? [{ label: pl ? "Uzgodniona stawka" : "Agreed fee", value: money(agreed.amount, agreed.currency, o.locale, true) }] : []),
          ...(pay?.account ? [{ label: pl ? "Konto" : "Account", value: pay.account, warn: flags.some((f) => /konta|IBAN|account/i.test(f)) }] : []),
          ...(pay ? [{ label: pl ? "Tytuł przelewu" : "Payment reference", value: pay.reference }] : []),
          { label: pl ? "Plik" : "File", value: inv?.file ? inv.file.name : pl ? "przysłana mailem" : "sent by email" },
        ],
        sources: reading ? [{ label: reading.source === "model" ? (pl ? "Agent odczytał fakturę z pliku" : "The agent read the invoice file") : pl ? "Agent odczytał dane z wiadomości twórcy" : "The agent read the creator's message", text: [reading.number, reading.payee, pay?.account].filter(Boolean).join(" · ") || "—" }] : [],
        flags,
        recommendation: flags.length ? { text: pl ? "Wyjaśnij to z twórcą przed zapłatą." : "Clear this up with the creator before paying.", option: null } : null,
        options: [
          {
            id: "paid",
            label: pl ? "Zapłacone" : "Paid",
            tone: "primary",
            actions: [{ action: "mark_paid", dealId: d.id }],
            effects: pl ? ["Zapisujemy, że faktura jest zapłacona. Sam przelew robisz w banku: Nabloki nie wysyła pieniędzy.", "Agent oceni współpracę i zaproponuje kolejne kroki."] : ["We record the invoice as paid. You make the transfer in your bank: Nabloki never moves money.", "The agent rates the collaboration and suggests next steps."],
          },
        ],
        urgent: false,
        habit: "invoice",
        habitLabel: pl ? "Faktura do zapłaty" : "Invoice to pay",
        batch: flags.length ? null : "payments",
      });
      return;
    }
    if (task.kind === "ship_label" && p.shipping.quote) {
      const q = p.shipping.quote;
      const to = q.to;
      const home = (run.brand?.market?.country ?? "").toUpperCase();
      const abroad = Boolean(home) && to.country !== home;
      const cost = money(q.amount, q.currency, o.locale, true);
      out.push({
        ...base,
        key,
        kind: "shipping",
        title: pl ? `Nadaj paczkę: ${d.creatorName}` : `Ship the parcel: ${d.creatorName}`,
        summary: pl ? `Paczka do ${d.creatorName} (${to.city}, ${to.country}) przez ${q.carrier}, koszt ${cost}.` : `A parcel to ${d.creatorName} (${to.city}, ${to.country}) with ${q.carrier}, costs ${cost}.`,
        body: null,
        bodyLabel: null,
        highlights: [],
        facts: [
          { label: pl ? "Do" : "To", value: [to.name, to.street1, `${to.zip} ${to.city}`, to.country].join(", ") },
          { label: pl ? "Przewoźnik" : "Carrier", value: `${q.carrier} · ${q.service}` },
          { label: pl ? "Koszt etykiety" : "Label cost", value: cost },
          { label: pl ? "Produkty" : "Products", value: s.production?.productsText || "—" },
        ],
        sources: p.address ? [{ label: pl ? "Adres podał twórca" : "Address given by the creator", text: p.address }] : [],
        flags: abroad ? [pl ? `Wysyłka za granicę (${to.country}): sprawdź, czy paczka nie wymaga deklaracji celnej.` : `Shipping abroad (${to.country}): check whether the parcel needs a customs declaration.`] : [],
        recommendation: { text: pl ? "Agent wybrał najtańszą dostępną usługę. Sprawdź adres, a potem nadaj." : "The agent picked the cheapest available service. Check the address, then ship.", option: "ship" },
        options: [
          {
            id: "ship",
            label: pl ? "Nadaj paczkę" : "Ship the parcel",
            tone: "primary",
            actions: [{ action: "ship_label", dealId: d.id }],
            effects: pl
              ? [`Kupimy etykietę ${q.carrier} za ${cost} na Twoim koncie przewoźnika.`, `Wyślemy ${d.creatorName} numer przesyłki.`, "Etykietę do wydruku znajdziesz w karcie współpracy. Doręczenie sprawdzamy sami."]
              : [`We buy a ${q.carrier} label for ${cost} on your carrier account.`, `We send ${d.creatorName} the tracking number.`, "The printable label is in the collaboration card. We check delivery ourselves."],
          },
          {
            id: "self",
            label: pl ? "Wyślę sam" : "I'll ship it myself",
            tone: "secondary",
            actions: [{ action: "mark_shipped", dealId: d.id }],
            effects: pl ? ["Nie kupujemy etykiety. Zapisujemy, że produkt wysyłasz sam."] : ["No label is bought. We record that you ship the product yourself."],
          },
        ],
        urgent: true,
        habit: "shipping:label",
        habitLabel: pl ? "Nadanie paczki" : "Shipping a parcel",
        batch: null,
      });
      return;
    }
    if (task.kind === "ship_manually") {
      out.push({
        ...base,
        key,
        kind: "shipping",
        title: pl ? `Wyślij produkt: ${d.creatorName}` : `Ship the product: ${d.creatorName}`,
        summary: pl ? `Wyślij produkt do ${d.creatorName}${p.address ? `: ${p.address.split("\n")[0]}` : ""}.` : `Ship the product to ${d.creatorName}${p.address ? `: ${p.address.split("\n")[0]}` : ""}.`,
        body: null,
        bodyLabel: null,
        highlights: [],
        facts: [
          { label: pl ? "Adres" : "Address", value: p.address ?? "—" },
          { label: pl ? "Produkty" : "Products", value: s.production?.productsText || "—" },
        ],
        sources: p.address ? [{ label: pl ? "Adres podał twórca" : "Address given by the creator", text: p.address }] : [],
        flags: [],
        recommendation: null,
        options: [
          {
            id: "shipped",
            label: pl ? "Wysłane" : "Shipped",
            tone: "primary",
            actions: [{ action: "mark_shipped", dealId: d.id }],
            effects: pl ? ["Zapisujemy wysyłkę. Agent przypomni twórcy o terminie szkicu."] : ["We record the shipment. The agent reminds the creator of the draft deadline."],
          },
        ],
        urgent: true,
        batch: null,
      });
      return;
    }
    // Anything else the agent couldn't handle: a message to check, a missed deadline, worrying comments.
    const labels: Record<string, [string, string]> = {
      check_message: ["Wiadomość do sprawdzenia", "A message to check"],
      overdue: ["Minął termin szkicu", "Draft deadline missed"],
      comment_alert: ["Niepokojące komentarze pod postem", "Worrying comments under the post"],
      disclosure_missing: ["Post bez oznaczenia reklamy", "Post without an ad disclosure"],
    };
    const suggested =
      task.kind === "disclosure_missing"
        ? pl
          ? "Hej! Dzięki za publikację. Prosimy o dodanie oznaczenia reklamy (#reklama lub oznaczenie płatnej współpracy na platformie), tak jak w umowie."
          : "Hi! Thanks for publishing. Please add the ad disclosure (#ad or the platform's paid partnership label), as agreed."
        : "";
    out.push({
      ...base,
      key,
      kind: "task",
      title: `${labels[task.kind]?.[pl ? 0 : 1] ?? task.kind}: ${d.creatorName}`,
      summary: `${labels[task.kind]?.[pl ? 0 : 1] ?? task.kind}: ${d.creatorName}.`,
      body: task.note || null,
      bodyLabel: task.note ? (pl ? "Co znalazł agent" : "What the agent found") : null,
      highlights: [],
      facts: [],
      sources: inbound ? [{ label: pl ? "Ostatnia wiadomość twórcy" : "The creator's last message", text: quote(inbound.body) }] : [],
      flags: [],
      recommendation: null,
      options: [
        ...(d.email
          ? [
              {
                id: "reply",
                label: pl ? "Wyślij odpowiedź" : "Send a reply",
                tone: "primary" as const,
                actions: [{ action: "resolve", dealId: d.id, decision: "send", body: suggested, agreed: true } as OutreachAction, { action: "clear_task", dealId: d.id } as OutreachAction],
                edit: { field: "body" as const, initial: suggested, required: true },
                effects: pl ? [`Wyślemy Twoją wiadomość do ${d.email}; sprawa zniknie z listy.`] : [`We send your message to ${d.email}; the item leaves the list.`],
              },
            ]
          : []),
        {
          id: "done",
          label: pl ? "Załatwione" : "Done",
          tone: "secondary",
          actions: [{ action: "clear_task", dealId: d.id }],
          effects: pl ? ["Sprawa zniknie z listy. Nic nie zostanie wysłane."] : ["The item leaves the list. Nothing is sent."],
        },
      ],
      urgent: true,
      batch: null,
    });
  };
  for (const d of o2.deals) {
    try {
      dealDecisions(d);
    } catch (e) {
      console.error("[nabloki] decisions skipped for a conversation", run.id, d.id, e instanceof Error ? e.message : e);
    }
  }
  out.push(...replacementDecisions(run, o));
  const next = nextSteps(run, o);
  if (next) out.push(next);
  out.push(...settingsProposals(run, o));
  applyHabits(out, o.habits, pl);
  withTranslations(run, out, pl);
  withManager(run, out, pl);
  withApprovals(run, out, pl);
  return sort(out);
}

/** The agent's proposals to keep the campaign full: a replacement per ended conversation, or a new search. */
function replacementDecisions(run: Run, o: DecisionOptions): Decision[] {
  const pl = o.locale === "pl";
  const out2 = run.outreach!;
  const s = out2.settings;
  const result: Decision[] = [];
  const why: Partial<Record<Deal["status"], [string, string]>> = {
    declined: ["odmówił(a) współpracy", "declined"],
    opted_out: ["poprosił(a) o brak kontaktu", "asked not to be contacted"],
    no_response: ["nie odpowiedział(a) mimo follow-upów", "never replied despite follow-ups"],
  };
  for (const rep of out2.replacements ?? []) {
    const old = out2.deals.find((d) => d.id === rep.forDealId);
    const next = rep.creatorId ? run.creators.find((c) => c.id === rep.creatorId) : null;
    if (rep.status !== "proposed" || !old || !next) continue;
    const profile = dossier(next, pl);
    const followers = Math.max(0, ...next.profiles.map((p) => p.followers ?? 0)) || null;
    result.push({
      key: `rep:${old.id}:${next.id}`,
      runId: run.id,
      dealId: null,
      kind: "replacement",
      title: pl ? `Zamiast ${old.creatorName}: ${next.name}` : `Instead of ${old.creatorName}: ${next.name}`,
      summary: pl
        ? `${old.creatorName} ${why[old.status]?.[0] ?? ""}. Na to miejsce proponuję ${next.name} (konto ${tierLabel(next.tier, pl)}, dopasowanie ${next.fitScore}/100).`
        : `${old.creatorName} ${why[old.status]?.[1] ?? ""}. In their place I suggest ${next.name} (${tierLabel(next.tier, pl)} account, fit ${next.fitScore}/100).`,
      creator: { name: next.name, email: null, tier: next.tier, followers },
      body: null,
      bodyLabel: null,
      highlights: [],
      facts: [{ label: pl ? "Wielkość konta" : "Account size", value: tierLabel(next.tier, pl) + (next.tier === old.tier ? (pl ? " (jak poprzednio)" : " (same as before)") : "") }, ...profile.facts],
      sources: [{ label: pl ? "Dlaczego szukamy zastępstwa" : "Why a replacement", text: `${old.creatorName} ${why[old.status]?.[pl ? 0 : 1] ?? old.status}.` }, ...profile.sources, ...evidenceSources(next, { emailSource: null } as Deal, pl)],
      flags: [],
      recommendation: { text: pl ? `Najlepiej dopasowana osoba z planu o podobnej wielkości konta (dopasowanie ${next.fitScore}/100).` : `The best fit left in the plan with a similar account size (fit ${next.fitScore}/100).`, option: "approve" },
      options: [
        {
          id: "approve",
          label: pl ? "Dodaj do rozmów" : "Add to conversations",
          tone: "primary",
          actions: [{ action: "accept_replacement", forDealId: old.id }],
          effects: pl
            ? [`Agent poszuka publicznego kontaktu do ${next.name} i napisze pierwszy mail, który ${autonomyText(s.autonomy.first, s, true)}.`]
            : [`The agent looks for ${next.name}'s public contact and writes a first email that ${autonomyText(s.autonomy.first, s, false)}.`],
        },
        {
          id: "reject",
          label: pl ? "Nie, dziękuję" : "No, thanks",
          tone: "secondary",
          actions: [{ action: "reject_replacement", forDealId: old.id }],
          effects: pl ? [`${next.name} nie zostanie dodany(a), a agent nie zaproponuje tej osoby ponownie w tej kampanii.`] : [`${next.name} isn't added and won't be proposed again in this campaign.`],
        },
      ],
      href: `/app/${run.id}`,
      since: rep.at,
      urgent: false,
      batch: "start",
    });
  }
  // Nobody suitable left in a campaign's plan: offer a new search (once per campaign).
  const empty = new Set((out2.replacements ?? []).filter((r) => r.status === "none").map((r) => out2.deals.find((d) => d.id === r.forDealId)?.campaignId).filter(Boolean) as string[]);
  for (const campaignId of empty) {
    if ((out2.moreRequests ?? []).some((m) => m.campaignId === campaignId)) continue;
    const campaign = run.campaigns.find((c) => c.id === campaignId);
    const ended = out2.deals.filter((d) => d.campaignId === campaignId && ENDED_STATUSES.includes(d.status)).length;
    result.push({
      key: `more:${campaignId}`,
      runId: run.id,
      dealId: null,
      kind: "more_creators",
      title: pl ? `Plan kampanii „${campaign?.name ?? ""}” się wyczerpał` : `The "${campaign?.name ?? ""}" plan ran out of creators`,
      summary: pl ? `W planie kampanii „${campaign?.name ?? ""}” nie ma już twórców na zastępstwo. Poszukać nowych?` : `The "${campaign?.name ?? ""}" plan has no one left to step in. Look for new creators?`,
      creator: null,
      body: null,
      bodyLabel: null,
      highlights: [],
      facts: [{ label: pl ? "Zakończone rozmowy bez współpracy" : "Conversations ended without a deal", value: String(ended) }],
      sources: [],
      flags: [],
      recommendation: null,
      options: [
        {
          id: "approve",
          label: pl ? "Poszukaj 5 nowych twórców" : "Find 5 new creators",
          tone: "primary",
          actions: [{ action: "find_more", campaignId }],
          effects: pl
            ? ["Agent dobierze 5 nowych twórców do tej kampanii i sprawdzi ich liczby. Pojawią się w planie, a propozycje zastępstw trafią tutaj do Twojej decyzji."]
            : ["The agent finds 5 new creators for this campaign and checks their numbers. They appear in the plan; replacement proposals come here for your decision."],
        },
        {
          id: "dismiss",
          label: pl ? "Nie teraz" : "Not now",
          tone: "secondary",
          actions: [{ action: "dismiss_more", campaignId }],
          effects: pl ? ["Agent nie będzie szukał nowych twórców do tej kampanii."] : ["The agent won't look for new creators for this campaign."],
        },
      ],
      href: `/app/${run.id}`,
      since: run.updatedAt,
      urgent: false,
      batch: null,
    });
  }
  return result;
}

/** After results come in: one summary of who performed and what the agent suggests next, from the report's numbers. */
function nextSteps(run: Run, o: DecisionOptions): Decision | null {
  const pl = o.locale === "pl";
  const out2 = run.outreach!;
  const published = out2.deals.filter((d) => d.production?.publishedUrl);
  const rated = published.filter((d) => d.production?.results?.rating);
  if (!rated.length || rated.length < published.length || (out2.nextStepsSeen ?? 0) >= rated.length) return null;
  const report = buildReport(run);
  const cur = report.currency;
  const byLabel = (l: string) => rated.filter((d) => d.production!.results!.rating!.label === l).map((d) => d.creatorName);
  const withCpm = report.creators.filter((c) => c.cpm !== null).sort((a, b) => a.cpm! - b.cpm!);
  const facts: Decision["facts"] = [
    { label: pl ? "Wydane" : "Spent", value: money(report.totals.cost, cur, o.locale) },
    ...(report.totals.revenue ? [{ label: pl ? "Sprzedaż z kodów" : "Code sales", value: money(report.totals.revenue, cur, o.locale) }] : []),
    ...(withCpm.length ? [{ label: pl ? "Najtańsze 1000 wyświetleń" : "Cheapest 1,000 views", value: `${withCpm[0].creatorName}: ${money(withCpm[0].cpm!, cur, o.locale)}` }] : []),
    ...(withCpm.length > 1 ? [{ label: pl ? "Najdroższe 1000 wyświetleń" : "Priciest 1,000 views", value: `${withCpm.at(-1)!.creatorName}: ${money(withCpm.at(-1)!.cpm!, cur, o.locale)}`, warn: true }] : []),
  ];
  const amb = byLabel("ambassador");
  const no = byLabel("no_repeat");
  const tips = [
    ...(amb.length ? [pl ? `Zaproś do stałej współpracy: ${amb.join(", ")} (propozycje czekają na liście do Twojej akceptacji).` : `Invite to a long-term collaboration: ${amb.join(", ")} (offers wait on the list for your approval).`] : []),
    ...(no.length ? [pl ? `Nie wracać do: ${no.join(", ")}. Agent nie zaproponuje ich w kolejnych kampaniach tej marki.` : `Don't return to: ${no.join(", ")}. The agent won't propose them for this brand again.`] : []),
    ...(withCpm.length > 1 ? [pl ? `W kolejnej kampanii postaw na twórców podobnych do ${withCpm[0].creatorName}: najniższy koszt dotarcia.` : `Next time, favour creators like ${withCpm[0].creatorName}: the lowest cost of reach.`] : []),
  ];
  return {
    key: `next:${rated.length}`,
    runId: run.id,
    dealId: null,
    kind: "next_steps",
    title: pl ? "Wyniki są gotowe: co dalej" : "Results are in: what next",
    summary: tips[0] ?? (pl ? "Wyniki kampanii są gotowe." : "The campaign results are in."),
    creator: null,
    body: tips.join("\n") || null,
    bodyLabel: pl ? "Propozycje agenta (z liczb w raporcie)" : "The agent's suggestions (from the report's numbers)",
    highlights: [],
    facts,
    sources: [{ label: pl ? "Skąd liczby" : "Where the numbers come from", text: pl ? "Raport kampanii: liczby z platform, kodów rabatowych i od twórców, liczone w kodzie." : "The campaign report: numbers from platforms, discount codes and creators, computed in code." }],
    flags: [],
    recommendation: null,
    options: [
      ...(() => {
        const plan = repeatPlan(run);
        if (out2.repeatedRunId || !plan.best.length) return [];
        const names = plan.best.map((d) => d.creatorName).join(", ");
        return [
          {
            id: "repeat",
            label: pl ? "Powtórz z najlepszymi" : "Repeat with the best",
            tone: "primary" as const,
            actions: [{ action: "repeat_best" as const, seen: rated.length }],
            effects: pl
              ? [`Agent przygotuje nową kampanię dla tej marki. ${names} będą już zaznaczeni, a agent dobierze podobnych twórców.`, ...(plan.skip.length ? [`Nie zaproponuje: ${plan.skip.join(", ")}.`] : []), "Nic nie zostanie wysłane, dopóki nie klikniesz „Zacznij”."]
              : [`The agent prepares a new campaign for this brand. ${names} will already be ticked and the agent finds similar creators.`, ...(plan.skip.length ? [`It won't propose: ${plan.skip.join(", ")}.`] : []), "Nothing is sent until you click “Start”."],
          },
        ];
      })(),
      {
        id: "approve",
        label: pl ? "Przeczytane" : "Got it",
        tone: out2.repeatedRunId || !repeatPlan(run).best.length ? "primary" : "secondary",
        actions: [{ action: "ack_next_steps", seen: rated.length }],
        effects: pl ? ["Podsumowanie zniknie z listy. Nic nie zostanie wysłane; propozycje stałej współpracy dalej czekają na Twoją decyzję osobno."] : ["The summary leaves the list. Nothing is sent; long-term offers still wait for your decision separately."],
      },
    ],
    href: `/app/${run.id}?tab=results`,
    since: run.updatedAt,
    urgent: false,
    batch: null,
  };
}

/**
 * When the person keeps deciding the same way, propose changing the setting once instead:
 * raise a fee limit they keep exceeding, or a minimum fit below which they keep saying no.
 * Applying always takes a click; the card says what stops coming back.
 */
function settingsProposals(run: Run, o: DecisionOptions): Decision[] {
  const pl = o.locale === "pl";
  const out2 = run.outreach!;
  const s = out2.settings;
  const dismissed = new Set(out2.dismissedProposals ?? []);
  const result: Decision[] = [];
  const base = (key: string, title: string, summary: string, facts: Decision["facts"], next: OutreachSettings, effects: string[], fewer: string): Decision => ({
    key,
    runId: run.id,
    dealId: null,
    kind: "settings_proposal",
    title,
    summary,
    creator: null,
    body: null,
    bodyLabel: null,
    highlights: [],
    facts,
    sources: [{ label: pl ? "Skąd ta propozycja" : "Why this suggestion", text: fewer }],
    flags: [],
    recommendation: null,
    options: [
      { id: "approve", label: pl ? "Zmień ustawienie" : "Change the setting", tone: "primary", actions: [{ action: "settings", settings: next }], effects },
      {
        id: "dismiss",
        label: pl ? "Zostaw jak jest" : "Keep it as it is",
        tone: "secondary",
        actions: [{ action: "dismiss_proposal", key }],
        effects: pl ? ["Nic się nie zmieni, a ta propozycja nie wróci."] : ["Nothing changes and this suggestion won't come back."],
      },
    ],
    href: `/app/${run.id}?tab=deals`,
    since: run.updatedAt,
    urgent: false,
    batch: null,
  });

  // Fee limits the person keeps going above, per account size.
  for (const tier of ["nano", "micro", "mid", "macro"] as Tier[]) {
    const above = out2.deals
      .filter((d) => d.tier === tier && d.agreedRate && d.agreedRate.currency.toUpperCase() === s.currency.toUpperCase() && d.agreedRate.amount > s.rateLimits[tier])
      .map((d) => d.agreedRate!.amount)
      .sort((a, b) => a - b);
    if (above.length < 3) continue;
    const median = above[Math.floor(above.length / 2)];
    const next = Math.ceil(median / 50) * 50;
    const key = `prop:limit:${tier}:${next}`;
    if (dismissed.has(key)) continue;
    const loc = o.locale;
    result.push(
      base(
        key,
        pl ? `Podnieść limit dla kont ${tierLabel(tier, true)}?` : `Raise the limit for ${tierLabel(tier, false)} accounts?`,
        pl
          ? `Już ${above.length} razy zgodziłeś(-aś) się na stawkę ponad limit ${money(s.rateLimits[tier], s.currency, loc)}. Podnieść go do ${money(next, s.currency, loc)}?`
          : `You've agreed to a fee above the ${money(s.rateLimits[tier], s.currency, loc)} limit ${above.length} times. Raise it to ${money(next, s.currency, loc)}?`,
        [
          { label: pl ? "Limit teraz" : "Limit now", value: money(s.rateLimits[tier], s.currency, loc) },
          { label: pl ? "Proponowany limit (mediana Twoich zgód)" : "Proposed limit (median of what you agreed)", value: money(next, s.currency, loc) },
          { label: pl ? "Zgody ponad limit" : "Agreements above the limit", value: above.map((a) => money(a, s.currency, loc)).join(", ") },
        ],
        { ...s, rateLimits: { ...s.rateLimits, [tier]: next } },
        pl
          ? [`Stawki do ${money(next, s.currency, loc)} agent poprowadzi w rozmowie sam, zamiast pytać Cię za każdym razem.`, "Potwierdzenie współpracy, umowa i płatność nadal czekają na Ciebie."]
          : [`The agent handles fees up to ${money(next, s.currency, loc)} in the conversation instead of asking you each time.`, "Confirming the collaboration, the agreement and payment still wait for you."],
        pl ? "Twoje decyzje w rozmowach z twórcami o tej wielkości konta." : "Your decisions in conversations with creators of this account size.",
      ),
    );
  }

  // First emails the person keeps stopping for creators with a low fit.
  const stopped = out2.deals.filter((d) => d.status === "stopped" && d.messages[0]?.kind === "first" && d.messages[0].status === "cancelled");
  const fits = stopped.map((d) => run.creators.find((c) => c.id === d.creatorId)?.fitScore ?? 100).filter((f) => f < 70);
  if (fits.length >= 3 && (s.minFit ?? 0) < Math.max(...fits) + 1) {
    const min = Math.min(90, Math.ceil((Math.max(...fits) + 1) / 5) * 5);
    const key = `prop:minfit:${min}`;
    if (!dismissed.has(key)) {
      result.push(
        base(
          key,
          pl ? "Pomijać twórców o niskim dopasowaniu?" : "Skip creators with a low fit?",
          pl ? `Zatrzymałeś(-aś) już ${fits.length} pierwsze maile do twórców z dopasowaniem poniżej ${min}/100. Nie proponować ich w ogóle?` : `You've stopped ${fits.length} first emails to creators with a fit below ${min}/100. Stop proposing them at all?`,
          [{ label: pl ? "Minimalne dopasowanie" : "Minimum fit", value: `${min}/100` }],
          { ...s, minFit: min },
          pl ? [`Agent nie zaproponuje zastępców ani nowych rozmów z twórcami poniżej ${min}/100.`, "Zawsze możesz to zmienić w ustawieniach."] : [`The agent won't propose replacements or new conversations with creators below ${min}/100.`, "You can change it any time in the settings."],
          pl ? "Pierwsze maile, które zatrzymałeś(-aś) w tej kampanii." : "First emails you stopped in this campaign.",
        ),
      );
    }
  }
  return result;
}

const ENDED_STATUSES: Deal["status"][] = ["declined", "opted_out", "no_response"];

function info(run: Run, key: string, kind: DecisionKind, title: string, href: string, since: string): Decision {
  return {
    key,
    runId: run.id,
    dealId: null,
    kind,
    title,
    summary: title,
    creator: null,
    body: null,
    bodyLabel: null,
    highlights: [],
    facts: [],
    sources: [],
    flags: [],
    recommendation: null,
    options: [],
    href,
    since,
    urgent: false,
    batch: null,
  };
}

const RANK: Record<DecisionKind, number> = { agreement: 0, escalation: 1, content: 2, contract: 3, shipping: 4, task: 5, message: 6, replacement: 7, more_creators: 8, invoice: 9, next_steps: 10, settings_proposal: 11, questions: 12, client_feedback: 13 };

/** "You usually choose…": after 4 of the last 5 same choices, that option is the recommended one. */
/**
 * A creator writing in a language the person doesn't read: the card shows a translation of
 * the text being approved and of the creator's last message. The original is what's sent.
 */
function withTranslations(run: Run, list: Decision[], pl: boolean) {
  for (const item of list) {
    const d = item.dealId ? run.outreach?.deals.find((x) => x.id === item.dealId) : null;
    if (!d || !foreign(d, run.locale)) continue;
    const lang = d.language.toUpperCase();
    if (item.body) {
      const m = d.messages.find((x) => x.body === item.body);
      const text = m ? translationOf(m) : null;
      item.translation = text
        ? { text, note: pl ? `Tłumaczenie z ${lang}, tylko do czytania: twórca dostanie oryginał powyżej.` : `Translation from ${lang}, for reading only: the creator gets the original above.` }
        : { text: null, note: pl ? `Tekst jest w języku ${lang}. Tłumaczenie pojawi się za chwilę.` : `The text is in ${lang}. A translation will appear shortly.` };
    }
    const inbound = [...d.messages].reverse().find((x) => x.direction === "in");
    const said = inbound ? translationOf(inbound) : null;
    if (said) item.sources = [...item.sources, { label: pl ? `Ostatnia wiadomość twórcy, przetłumaczona z ${lang}` : `The creator's last message, translated from ${lang}`, text: quote(said) }];
  }
}

/** A manager or agency answers for the creator: the card says who writes, where replies go, and their rates. */
function withManager(run: Run, list: Decision[], pl: boolean) {
  for (const item of list) {
    const d = item.dealId ? run.outreach?.deals.find((x) => x.id === item.dealId) : null;
    if (!d?.manager || !["escalation", "agreement", "message"].includes(item.kind)) continue;
    const m = d.manager;
    // What each option says it does: our replies now go to that address.
    if (d.email && m.email !== d.email) for (const o of item.options) o.effects = o.effects.map((e) => e.split(d.email!).join(m.email));
    item.facts = [
      ...item.facts,
      { label: pl ? "Kto odpisuje" : "Who replies", value: m.byWords ? (pl ? `Manager lub agencja twórcy (${m.email}); odpowiedzi idą do nich` : `The creator's manager or agency (${m.email}); replies go to them`) : pl ? `Twórca z innego adresu (${m.email}); odpowiedzi idą na ten adres` : `The creator from another address (${m.email}); replies go there` },
      ...m.rateCard.slice(0, 4).map((r) => ({ label: pl ? `Cennik: ${r.format}` : `Rate card: ${r.format}`, value: money(r.amount, r.currency, pl ? "pl" : "en"), warn: r.currency === run.outreach!.settings.currency && d.tier in run.outreach!.settings.rateLimits && r.amount > run.outreach!.settings.rateLimits[d.tier] })),
    ];
  }
}

/**
 * Larger companies: an agreement or terms above an amount also need a named person. The card
 * says who approved, who's left, and what a click does for someone who isn't that person.
 */
function withApprovals(run: Run, list: Decision[], pl: boolean) {
  const s = run.outreach?.settings;
  if (!s?.approvals) return;
  for (const item of list) {
    const d = item.dealId ? run.outreach!.deals.find((x) => x.id === item.dealId) : null;
    if (!d) continue;
    const contract = item.kind === "contract";
    const terms = item.kind === "agreement" || (item.kind === "escalation" && item.options.some((o) => o.actions.some((a) => a.action === "resolve" && "agreed" in a && a.agreed)));
    const required = contract ? contractApprover(s) : terms ? spendApprover(s, d) : null;
    if (!required) continue;
    const done = (contract ? d.production?.contract?.approvals : d.termsApprovals) ?? [];
    const waiting = stillWaitingFor(required, done);
    const who = pl ? (contract ? "dział prawny / prawnik" : "przełożony (kwota powyżej limitu)") : contract ? "legal" : "manager (amount above the limit)";
    item.facts = [
      ...item.facts,
      { label: pl ? "Zgody" : "Approvals", value: [...done.map((a) => `✓ ${a.by}`), waiting ? `${pl ? "czeka" : "waiting"}: ${waiting} (${who})` : ""].filter(Boolean).join(" · "), warn: Boolean(waiting) },
    ];
    if (!waiting) continue;
    item.flags = [...item.flags, pl ? `Potrzebna też zgoda: ${waiting} (${who}).` : `Also needs approval from ${waiting} (${who}).`];
    item.batch = null;
    for (const o of item.options) {
      const approves = o.actions.some((a) => a.action === (contract ? "approve_contract" : "resolve") && (contract || ("agreed" in a && a.agreed)));
      if (approves) o.effects = [pl ? `Jeśli nie jesteś ${waiting}: zapiszemy Twoją zgodę, a ${contract ? "umowa wyjdzie" : "odpowiedź wyjdzie"} po zgodzie ${waiting}.` : `If you aren't ${waiting}: we record your approval; the ${contract ? "agreement" : "reply"} goes out once ${waiting} approves.`, ...o.effects];
    }
  }
}

function applyHabits(list: Decision[], habits: Habits | undefined, pl: boolean) {
  if (!habits) return;
  for (const d of list) {
    const usual = d.habit ? usualChoice(habits[d.habit]) : null;
    if (!usual || !d.options.some((o) => o.id === usual.option)) continue;
    const label = d.options.find((o) => o.id === usual.option)!.label;
    const note = pl ? `Zwykle wybierasz: ${label} (${usual.n} z ${usual.of}).` : `You usually choose: ${label} (${usual.n} of ${usual.of}).`;
    d.recommendation = { text: d.recommendation && d.recommendation.option !== usual.option ? `${note} ${pl ? "Agent poleca inaczej:" : "The agent suggests otherwise:"} ${d.recommendation.text}` : note, option: usual.option };
  }
}

function sort(list: Decision[]) {
  // Variants carry their own text: mark their amounts and commitments too.
  for (const d of list) {
    const extra = d.options.flatMap((o) => (o.edit && o.edit.initial !== d.body ? highlightsIn(o.edit.initial) : []));
    if (extra.length) d.highlights = [...new Set([...d.highlights, ...extra])].sort((a, b) => b.length - a.length);
  }
  return list.sort((a, b) => Number(b.urgent) - Number(a.urgent) || RANK[a.kind] - RANK[b.kind] || a.since.localeCompare(b.since));
}

/** Rough seconds a person needs per decision, to say how long the review takes. */
const SECONDS: Record<DecisionKind, number> = {
  message: 25,
  agreement: 60,
  escalation: 90,
  contract: 120,
  content: 90,
  invoice: 30,
  shipping: 30,
  task: 60,
  replacement: 20,
  more_creators: 15,
  next_steps: 45,
  settings_proposal: 30,
  client_feedback: 60,
  questions: 120,
};

export function estimateMinutes(items: Pick<Decision, "kind" | "batch">[]) {
  // Items in a pack are skimmed together: a third of the time each.
  const secs = items.reduce((n, d) => n + (d.batch ? SECONDS[d.kind] / 3 : SECONDS[d.kind]), 0);
  return Math.max(1, Math.round(secs / 60));
}

/** The option a person most likely wants: the agent's recommendation, else the first primary one. */
export const mainOption = (d: Pick<Decision, "options" | "recommendation">) =>
  d.options.find((o) => o.id === d.recommendation?.option) ?? d.options.find((o) => o.tone === "primary") ?? d.options[0] ?? null;

/** Puts the person's edited text into the option's actions. */
export function withEdit(option: DecisionOption, text: string | null): OutreachAction[] {
  if (!option.edit || text === null || text === option.edit.initial) return option.actions;
  const field = option.edit.field;
  if (field === "message") {
    const first = option.actions[0] as Extract<OutreachAction, { messageId: string }>;
    return [{ action: "edit", messageId: first.messageId, subject: option.edit.subject ?? "", body: text } as OutreachAction, ...option.actions];
  }
  // The agent's text travels along, so the person's changes can teach the agent the house style.
  return option.actions.map((a, i) => (i === 0 ? ({ ...a, [field]: text, ...(a.action === "resolve" ? { draft: option.edit!.initial } : {}) } as OutreachAction) : a));
}

// Re-exported for the template preview in the decision card.
export { fillTemplate };
