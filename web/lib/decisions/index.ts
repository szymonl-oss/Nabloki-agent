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

export type DecisionKind = "message" | "agreement" | "escalation" | "contract" | "content" | "invoice" | "shipping" | "task" | "client_feedback" | "questions";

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
  /** Opens the full context (deal card, plan…). */
  href: string;
  since: string;
  /** Blocks a creator or has a deadline: shown first and notified right away. */
  urgent: boolean;
  /** Similar decisions that can be reviewed and approved together; null = always one by one. */
  batch: "start" | "routine" | "contracts" | null;
};

export type DecisionOptions = {
  locale: "pl" | "en";
  /** Benchmarks of the workspace, for "typical fee" (optional). */
  benchmarks?: Benchmarks | null;
  /** The agency's client approves drafts before the creator hears back. */
  clientApproval?: boolean;
};

const ROUTINE: Message["kind"][] = ["followup", "reminder", "stats_request", "invoice_request", "details_request"];

const money = (amount: number, currency: string, locale: string) => {
  try {
    return new Intl.NumberFormat(locale === "pl" ? "pl-PL" : "en-GB", { style: "currency", currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return `${amount} ${currency}`;
  }
};
const day = (iso: string | null | undefined, locale: string) => (iso ? new Date(iso).toLocaleDateString(locale === "pl" ? "pl-PL" : "en-GB", { day: "numeric", month: "long" }) : null);
const quote = (text: string, max = 500) => {
  const t = ownText(text).trim();
  return t.length > max ? `${t.slice(0, max)}…` : t;
};

function autonomyText(a: Autonomy, s: OutreachSettings, pl: boolean) {
  if (a === "approve") return pl ? "poczeka na Twoją akceptację" : "will wait for your approval";
  if (a === "veto") return pl ? `wyjdzie sam po ${s.vetoHours} godz., chyba że go zatrzymasz` : `will go out after ${s.vetoHours} h unless you stop it`;
  return pl ? "wyjdzie sam od razu" : "will go out right away";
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
  facts.push({ label: pl ? `Twój limit (${deal.tier})` : `Your limit (${deal.tier})`, value: money(limit, s.currency, o.locale) });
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

const lastInbound = (deal: Deal) => [...deal.messages].reverse().find((m) => m.direction === "in");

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
      yes.push(pl ? `Odpowiedź trafi do wątku z twórcą; agent przeczyta jego kolejną wiadomość, a jego odpowiedź ${autonomyText(s.autonomy.reply, s, pl)}.` : `The reply goes into the thread; the agent reads the creator's next message and its answer ${autonomyText(s.autonomy.reply, s, pl)}.`);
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
  const tag = prod.disclosureTags.find((t) => lower.includes(t.toLowerCase()));
  facts.push({ label: pl ? "Oznaczenie reklamy" : "Ad disclosure", value: tag ? `✓ ${around(tag)}` : `✗ ${pl ? "brak" : "missing"} (${prod.disclosureTags.join(", ")})`, warn: !tag });
  const code = deal.production?.discount?.code;
  if (code) facts.push({ label: pl ? "Kod rabatowy" : "Discount code", value: lower.includes(code.toLowerCase()) ? `✓ ${around(code)}` : `✗ ${pl ? "brak" : "missing"} ${code}`, warn: !lower.includes(code.toLowerCase()) });
  for (const m of prod.mustMention) facts.push({ label: pl ? "Wymagana wzmianka" : "Required mention", value: lower.includes(m.toLowerCase()) ? `✓ ${around(m)}` : `✗ ${m}`, warn: !lower.includes(m.toLowerCase()) });
  const check = checkContent({ submission, settings: prod, discountCode: code ?? null, avoid: run.brand?.avoid ?? [], locale: pl ? "pl" : "en" });
  for (const issue of check.issues.filter((i) => /zakazany|off-limits/i.test(i))) facts.push({ label: pl ? "Do sprawdzenia" : "To check", value: issue, warn: true });
  return facts;
}

/** Fixed parts of the template the agreement no longer contains: the agent (or someone) changed them. */
export function contractDeviations(template: string, text: string) {
  return template
    .split(/\{\{\w+\}\}/)
    .flatMap((part) => part.split("\n"))
    .map((s) => s.trim())
    .filter((s) => s.length >= 15 && !text.includes(s));
}

function contractDecision(run: Run, deal: Deal, base: Omit<Decision, "kind" | "title" | "body" | "bodyLabel" | "highlights" | "facts" | "sources" | "flags" | "recommendation" | "options" | "batch" | "urgent">, pl: boolean): Decision {
  const p = deal.production!;
  const s = run.outreach!.settings;
  const text = p.contract?.text ?? "";
  const flags: string[] = [];
  const blank = text.match(/\{\{\w+\}\}/g);
  if (blank) flags.push(pl ? `Niewypełnione pola: ${[...new Set(blank)].join(", ")}` : `Unfilled fields: ${[...new Set(blank)].join(", ")}`);
  if (deal.agreedRate && !text.includes(String(deal.agreedRate.amount))) flags.push(pl ? `Uzgodniona kwota ${money(deal.agreedRate.amount, deal.agreedRate.currency, "pl")} nie występuje w umowie` : `The agreed fee ${money(deal.agreedRate.amount, deal.agreedRate.currency, "en")} isn't in the agreement`);
  const deviations = s.production ? contractDeviations(s.production.contractTemplate, text) : [];
  for (const d of deviations.slice(0, 5)) flags.push(pl ? `Zmieniony fragment szablonu: „${d}”` : `Changed template text: "${d}"`);
  const facts: Decision["facts"] = [
    { label: pl ? "Wynagrodzenie" : "Fee", value: deal.agreedRate ? money(deal.agreedRate.amount, deal.agreedRate.currency, pl ? "pl" : "en") : pl ? "produkty (barter)" : "products (gifting)" },
    { label: pl ? "Szkic do" : "Draft due", value: day(p.draftDueAt, pl ? "pl" : "en") ?? "—" },
    { label: pl ? "Publikacja do" : "Publish by", value: day(p.publishDueAt, pl ? "pl" : "en") ?? "—" },
    { label: pl ? "Względem szablonu" : "Against the template", value: deviations.length ? (pl ? `${deviations.length} zmian(y)` : `${deviations.length} change(s)`) : pl ? "bez zmian, wypełnione tylko pola" : "unchanged, fields filled only", warn: deviations.length > 0 },
  ];
  return {
    ...base,
    kind: "contract",
    title: pl ? `Umowa z ${deal.creatorName}` : `Agreement with ${deal.creatorName}`,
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

  for (const d of o2.deals) {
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
                  effects: [...sendEffects, pl ? "Współpraca nie będzie oznaczona jako dogadana; agent poprowadzi dalej rozmowę, a jego odpowiedzi " + autonomyText(s.autonomy.reply, s, true) + "." : "The collaboration isn't marked as agreed; the agent continues the conversation and its replies " + autonomyText(s.autonomy.reply, s, false) + "."],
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
        batch: null,
      });
    }

    // Messages the agent wrote that wait for a click.
    for (const m of d.messages.filter((x) => x.direction === "out" && x.status === "awaiting_approval")) {
      const fx = messageEffects(run, d, m, pl);
      const sources: Decision["sources"] = m.kind === "first" ? evidenceSources(creator, d, pl) : [];
      const facts: Decision["facts"] = m.kind === "first" || m.kind === "reply" ? feeFacts(run, d, o) : [];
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
        batch: held ? null : m.kind === "first" ? "start" : ROUTINE.includes(m.kind) ? "routine" : null,
      });
    }

    // Production steps only a person takes.
    const p = d.production;
    const task = p?.task;
    if (!p || !task) continue;
    const key = `task:${d.id}:${task.kind}:${p.reviews.length}`;
    if (task.kind === "approve_contract" && p.contract) {
      out.push(contractDecision(run, d, { ...base, key }, pl));
      continue;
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
        body: submission,
        bodyLabel: pl ? "Szkic twórcy" : "The creator's draft",
        highlights: highlightsIn(submission),
        facts: contentChecklist(run, d, submission, pl),
        sources: p.brief ? [{ label: pl ? "Brief wysłany twórcy" : "Brief sent to the creator", text: quote(p.brief.text, 600) }] : [],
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
      continue;
    }
    if (task.kind === "pay_invoice") {
      const inv = p.results?.invoice;
      const agreed = d.agreedRate;
      const differs = Boolean(inv?.amount && agreed && inv.amount !== agreed.amount);
      out.push({
        ...base,
        key,
        kind: "invoice",
        title: pl ? `Faktura do zapłaty: ${d.creatorName}` : `Invoice to pay: ${d.creatorName}`,
        body: null,
        bodyLabel: null,
        highlights: [],
        facts: [
          { label: pl ? "Kwota na fakturze" : "Invoice amount", value: inv?.amount ? money(inv.amount, inv.currency ?? s.currency, o.locale) : task.note || "—", warn: differs },
          ...(agreed ? [{ label: pl ? "Uzgodniona stawka" : "Agreed fee", value: money(agreed.amount, agreed.currency, o.locale) }] : []),
          { label: pl ? "Plik" : "File", value: inv?.file ? inv.file.name : pl ? "przysłana mailem" : "sent by email" },
        ],
        sources: [],
        flags: differs ? [pl ? "Kwota na fakturze różni się od uzgodnionej stawki" : "The invoice amount differs from the agreed fee"] : [],
        recommendation: differs ? { text: pl ? "Wyjaśnij różnicę z twórcą przed zapłatą." : "Clear up the difference with the creator before paying.", option: null } : null,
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
        batch: null,
      });
      continue;
    }
    if (task.kind === "ship_manually") {
      out.push({
        ...base,
        key,
        kind: "shipping",
        title: pl ? `Wyślij produkt: ${d.creatorName}` : `Ship the product: ${d.creatorName}`,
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
      continue;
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
  }
  return sort(out);
}

function info(run: Run, key: string, kind: DecisionKind, title: string, href: string, since: string): Decision {
  return {
    key,
    runId: run.id,
    dealId: null,
    kind,
    title,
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

const RANK: Record<DecisionKind, number> = { agreement: 0, escalation: 1, content: 2, contract: 3, shipping: 4, task: 5, message: 6, invoice: 7, questions: 8, client_feedback: 9 };

function sort(list: Decision[]) {
  return list.sort((a, b) => Number(b.urgent) - Number(a.urgent) || RANK[a.kind] - RANK[b.kind] || a.since.localeCompare(b.since));
}

/** Puts the person's edited text into the option's actions. */
export function withEdit(option: DecisionOption, text: string | null): OutreachAction[] {
  if (!option.edit || text === null || text === option.edit.initial) return option.actions;
  const field = option.edit.field;
  if (field === "message") {
    const first = option.actions[0] as Extract<OutreachAction, { messageId: string }>;
    return [{ action: "edit", messageId: first.messageId, subject: option.edit.subject ?? "", body: text } as OutreachAction, ...option.actions];
  }
  return option.actions.map((a, i) => (i === 0 ? ({ ...a, [field]: text } as OutreachAction) : a));
}

// Re-exported for the template preview in the decision card.
export { fillTemplate };
