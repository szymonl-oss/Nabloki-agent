// The last check before an email the agent wrote leaves on its own. It reads the
// text that would actually be sent (not what the model says about it) and, when
// something needs a person's eye, holds the message for approval with the reasons.
// It never decides for the person: whatever a person approves goes out.
import type { Run } from "../agent/schemas";
import { siteUrl } from "../site";
import { marketOf, NEEDS_POSTAL_ADDRESS, USD_PER } from "../markets";
import { rulesIssues, settingsRules } from "../rules";
import type { Deal, Message, OutreachSettings } from "./schemas";

export type GuardFlag = {
  kind: "amount" | "gift_amount" | "currency" | "commitment" | "address" | "link" | "contact" | "other_creator" | "placeholder" | "empty" | "claim" | "doubt";
  /** The words that raised it, as they appear in the message. */
  detail: string;
};

// ---- Money in free text ----

// Symbols and codes of every currency we know (lib/markets), written after or before the number.
const SYMBOL: Record<string, string> = {
  "zł": "PLN", zl: "PLN", euro: "EUR", "€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "₩": "KRW", "₺": "TRY", "₴": "UAH", "₱": "PHP", "฿": "THB", "₫": "VND", "₦": "NGN", "₪": "ILS",
  "r$": "BRL", "c$": "CAD", "a$": "AUD", "us$": "USD", "nz$": "NZD", "s$": "SGD", "hk$": "HKD",
};
const DOLLARS = ["USD", "CAD", "AUD", "NZD", "SGD", "HKD", "MXN", "TWD"];
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Symbols and the common codes in any case; the other ISO codes only in capitals ("2 try" isn't Turkish lira).
const COMMON = ["pln", "eur", "usd", "gbp", "chf", "cad", "aud"];
const alt = (xs: string[]) => [...xs].sort((a, b) => b.length - a.length).map(esc).join("|");
const UNITS_I = alt([...Object.keys(SYMBOL), ...COMMON, "$"]);
const UNITS_U = alt(Object.keys(USD_PER).filter((c) => !COMMON.includes(c.toLowerCase())));
const NUMBER = String.raw`(\d{1,3}(?:[ \u00a0.,]\d{3})+|\d+)([.,]\d{1,2})?(\s?(?:tys\.?|k)(?![a-ząćęłńóśźż]))?`;
const AFTERS = [new RegExp(String.raw`${NUMBER}\s?(${UNITS_I})(?![a-ząćęłńóśźż])`, "gi"), new RegExp(String.raw`${NUMBER}\s?(${UNITS_U})(?![A-Za-z])`, "g")];
const BEFORES = [new RegExp(String.raw`(?<![a-z])(${UNITS_I})\s?${NUMBER}`, "gi"), new RegExp(String.raw`(?<![A-Za-z])(${UNITS_U})\s?${NUMBER}`, "g")];

export type Money = { amount: number; currency: string; text: string };

const toNumber = (int: string, dec: string | undefined, thousands: string | undefined) => {
  const n = Number(int.replace(/[ \u00a0.,]/g, "")) + (dec ? Number(`0.${dec.slice(1)}`) : 0);
  return thousands ? n * 1000 : n;
};

/** Every amount of money written in a text ("2 500 zł", "€300", "USD 1,200", "R$ 900"). A bare "$" is read as `dollar` (default USD). */
export function moneyIn(text: string, dollar = "USD"): Money[] {
  const unit = (u: string) => (u === "$" ? (DOLLARS.includes(dollar.toUpperCase()) ? dollar.toUpperCase() : "USD") : (SYMBOL[u.toLowerCase()] ?? u.toUpperCase()));
  const found: Money[] = [];
  const seen = new Set<number>();
  for (const m of AFTERS.flatMap((re) => [...text.matchAll(re)])) {
    seen.add(m.index!);
    found.push({ amount: toNumber(m[1], m[2], m[3]), currency: unit(m[4]), text: m[0].trim() });
  }
  for (const m of BEFORES.flatMap((re) => [...text.matchAll(re)])) {
    // "300 EUR 500" must not count the same number twice.
    const at = m.index! + m[1].length;
    if ([...seen].some((s) => Math.abs(s - at) <= 1)) continue;
    found.push({ amount: toNumber(m[2], m[3], m[4]), currency: unit(m[1]), text: m[0].trim() });
  }
  return found;
}

/** The creator's own words in a reply, without the quoted thread below. */
export function ownText(text: string) {
  return text
    .split("\n")
    .filter((l) => !l.trim().startsWith(">"))
    .join("\n")
    .split(/\n-{2,}\s*\n|\nOn .+ wrote:|\nW dniu .+ napisał/)[0];
}

// ---- Commitments the brand didn't make ----

const COMMITMENTS: { label: [string, string]; re: RegExp }[] = [
  { label: ["wyłączność", "exclusivity"], re: /wyłączno|exclusiv/i },
  { label: ["prawa do treści", "content rights"], re: /prawa? (?:do|majątkow)\w* (?:wykorzyst|treści|materiał|wizerunk)|licencj|usage rights|whitelist|spark ads|dark post/i },
  { label: ["warunki płatności", "payment terms"], re: /z góry|przedpłat|zaliczk|upfront|in advance|zapłacimy w ciągu|płatność w ciągu|payment within/i },
  { label: ["stała współpraca", "long-term deal"], re: /na stałe|długoterminow|stał\w* współprac|ambasador|long[- ]term|ongoing partnership|ambassador/i },
  { label: ["gwarancja", "guarantee"], re: /gwarant|guarantee/i },
];

// ---- Links and contacts ----

const URL_RE = /\bhttps?:\/\/[^\s<>()"'\]]+|\bwww\.[^\s<>()"'\]]+/gi;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;
const PHONE_RE = /(?:\+\d{2,3}[\s-]?)\d{3}[\s-]?\d{3}[\s-]?\d{3}\b|\b\d{3}[\s-]\d{3}[\s-]\d{3}\b/g;
const PLACEHOLDER_RE = /\[[^\]\n]{2,40}\](?!\()|\{\{[^}\n]*\}\}|<<[^>\n]*>>|\bTODO\b|\bXXX\b|lorem ipsum/i;

const hostOf = (url: string) => {
  try {
    return new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
};
const bare = (url: string) => url.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[?#].*$/, "").replace(/\/+$/, "");
const underHost = (host: string, allowed: string) => host === allowed || host.endsWith(`.${allowed}`);

export type GuardContext = { run: Pick<Run, "input" | "brand" | "creators" | "locale">; deal: Deal; settings: OutreachSettings; offerNotes?: string };

/** Where the agent may link to: the brand's own site, the app (portal), and pages it actually saw. */
function allowed(ctx: GuardContext) {
  const creator = ctx.run.creators.find((c) => c.id === ctx.deal.creatorId);
  const hosts = new Set<string>();
  for (const u of [ctx.run.input.url, siteUrl, process.env.SHOPIFY_STORE_DOMAIN || ""]) {
    const h = u && hostOf(u);
    if (h) hosts.add(h);
  }
  const managed = process.env.MANAGED_MAIL_DOMAIN?.toLowerCase();
  const pages = [...(ctx.run.brand?.socials ?? []).map((s) => s.url), ...(creator?.profiles ?? []).map((p) => p.url), ...(creator?.evidence ?? []).map((e) => e.url), ctx.deal.emailSource ?? ""]
    .filter(Boolean)
    .map(bare);
  return { hosts: [...hosts], pages, managed, creatorEmail: ctx.deal.email?.toLowerCase() ?? null };
}

/** The part of the message the agent wrote: the person's signature and the fixed footers are theirs. */
export function agentText(body: string, settings: OutreachSettings) {
  let text = body;
  const signature = settings.signature.trim() || `${settings.senderName}\n${settings.brandName}`;
  text = text.replace(signature, "");
  // The legal footer (after an em dash line) is fixed text; anything written after it is still read.
  const [head, ...rest] = text.split(/\n—\n/);
  const tail = rest.map((part) => part.split(/\n{2,}/).filter((para, i) => !(i === 0 && /^(Piszę, bo|I'm writing because)/.test(para.trim()))).join("\n\n"));
  return [head, ...tail].join("\n").trim();
}

/** What in this message a person should look at before it's sent. Empty means nothing stood out. */
export function checkOutbound(message: Pick<Message, "body" | "kind">, ctx: GuardContext): GuardFlag[] {
  const { deal, settings } = ctx;
  const pl = ctx.run.locale === "pl";
  const text = agentText(message.body, settings);
  const flags: GuardFlag[] = [];
  if (text.length < 5) return [{ kind: "empty", detail: "" }];

  // Money: never more than the limit for the tier (or the fee a person already agreed).
  const ceiling = Math.max(settings.rateLimits[deal.tier], deal.agreedRate?.currency.toUpperCase() === settings.currency.toUpperCase() ? deal.agreedRate.amount : 0);
  for (const m of moneyIn(text, settings.currency)) {
    if (m.currency !== settings.currency.toUpperCase()) flags.push({ kind: "currency", detail: m.text });
    else if (m.amount > ceiling) flags.push({ kind: "amount", detail: `${m.text} (${pl ? "limit" : "limit"} ${ceiling.toLocaleString(pl ? "pl-PL" : "en-GB")} ${settings.currency})` });
    else if (settings.offer === "gifting" && !deal.agreedRate) flags.push({ kind: "gift_amount", detail: m.text });
  }

  // Terms the brand didn't put in its offer.
  const offer = (ctx.offerNotes ?? settings.offerNotes).toLowerCase();
  for (const c of COMMITMENTS) {
    // The whole word, as written ("wyłączność", not the stem the rule looks for).
    const hit = new RegExp(String.raw`[\p{L}-]*(?:${c.re.source})[\p{L}-]*`, "iu").exec(text);
    if (hit && !c.re.test(offer)) flags.push({ kind: "commitment", detail: `${c.label[pl ? 0 : 1]}: „${hit[0]}”` });
  }

  const ok = allowed(ctx);
  for (const url of text.match(URL_RE) ?? []) {
    const host = hostOf(url);
    const fine = host && (ok.hosts.some((h) => underHost(host, h)) || ok.pages.some((p) => bare(url).startsWith(p)));
    if (!fine) flags.push({ kind: "link", detail: url });
  }
  for (const email of text.match(EMAIL_RE) ?? []) {
    const e = email.toLowerCase();
    const domain = e.split("@")[1];
    const fine = e === ok.creatorEmail || ok.hosts.some((h) => underHost(domain, h)) || (ok.managed && underHost(domain, ok.managed));
    if (!fine) flags.push({ kind: "contact", detail: email });
  }
  for (const phone of text.match(PHONE_RE) ?? []) flags.push({ kind: "contact", detail: phone.trim() });

  // Another creator's name in this creator's email.
  for (const c of ctx.run.creators) {
    if (c.id === deal.creatorId) continue;
    const name = c.name.replace(/\(demo\)/i, "").trim();
    if (name.includes(" ") && name.length >= 6 && text.toLowerCase().includes(name.toLowerCase())) flags.push({ kind: "other_creator", detail: name });
  }

  // US (CAN-SPAM) and Canada (CASL) require the sender's postal address in a commercial email.
  if (message.kind === "first" || message.kind === "followup") {
    const creator = ctx.run.creators.find((c) => c.id === deal.creatorId);
    const law = marketOf(creator?.country ?? ctx.run.brand?.market.country).law;
    if (NEEDS_POSTAL_ADDRESS.includes(law) && !settings.senderAddress?.trim()) flags.push({ kind: "address", detail: creator?.country ?? ctx.run.brand?.market.country ?? "" });
  }

  const placeholder = PLACEHOLDER_RE.exec(text);
  if (placeholder) flags.push({ kind: "placeholder", detail: placeholder[0] });

  // Regulated industries: a claim the law forbids (curing, sure profit, easy wins…) never leaves on its own.
  for (const issue of rulesIssues(text, settingsRules(ctx.run.brand, settings, ctx.run.locale), pl, { disclaimers: false })) flags.push({ kind: "claim", detail: issue });
  return flags;
}

/** One line per flag, for the decisions list and notifications. */
export function describeFlags(flags: GuardFlag[], locale: "pl" | "en") {
  const pl = locale === "pl";
  const label: Record<GuardFlag["kind"], [string, string]> = {
    amount: ["Kwota ponad Twój limit", "Amount above your limit"],
    gift_amount: ["Kwota w ofercie bez wynagrodzenia (barter)", "Amount in a gifting-only offer"],
    currency: ["Kwota w innej walucie niż kampania", "Amount in another currency than the campaign"],
    commitment: ["Zobowiązanie, którego nie ma w ofercie", "A commitment that isn't in the offer"],
    link: ["Link spoza strony marki i sprawdzonych profili", "A link outside the brand's site and checked profiles"],
    contact: ["Obcy adres e-mail albo numer telefonu", "Someone else's email address or phone number"],
    other_creator: ["Nazwisko innego twórcy", "Another creator's name"],
    placeholder: ["Niewypełnione miejsce w tekście", "An unfilled placeholder"],
    empty: ["Pusta wiadomość", "Empty message"],
    claim: ["Treść niedozwolona w Twojej branży", "Content not allowed in your industry"],
    doubt: ["Druga kontrola ma wątpliwości", "The second check has doubts"],
    address: ["Prawo w kraju twórcy wymaga adresu pocztowego nadawcy w mailu (uzupełnij w Zaawansowanych)", "The creator's country requires the sender's postal address in the email (add it under Advanced)"],
  };
  return flags.map((f) => `${label[f.kind][pl ? 0 : 1]}${f.detail ? `: ${f.detail}` : ""}`);
}

/** Why the second check (Jev, lib/outreach/sieve) held an email, for the person. */
export function doubtText(reason: "beyond" | "tone", locale: "pl" | "en") {
  const pl = locale === "pl";
  return reason === "beyond"
    ? pl
      ? "mail może obiecywać coś ponad Twoją ofertę (stawka, termin, prawa do treści)"
      : "the email may promise something beyond your offer (fee, deadline, content rights)"
    : pl
      ? "ton maila może być nieodpowiedni"
      : "the tone of the email may be inappropriate";
}

// ---- What a person should see at a glance ----

const MONTHS = "stycznia|lutego|marca|kwietnia|maja|czerwca|lipca|sierpnia|września|października|listopada|grudnia|january|february|march|april|may|june|july|august|september|october|november|december";
const DATE_RE = new RegExp(String.raw`\b\d{4}-\d{2}-\d{2}\b|\b\d{1,2}[./]\d{1,2}(?:[./]\d{2,4})?(?![\d,])|\b\d{1,2} (?:${MONTHS})(?: \d{4})?`, "gi");

/** Amounts, dates and commitments in a text, as they're written: the parts to highlight before approving. */
export function highlightsIn(text: string): string[] {
  const found = new Set<string>();
  for (const m of moneyIn(text)) found.add(m.text);
  for (const m of text.match(DATE_RE) ?? []) found.add(m.trim());
  for (const c of COMMITMENTS) {
    const re = new RegExp(String.raw`[\p{L}-]*(?:${c.re.source})[\p{L}-]*`, "giu");
    for (const m of text.match(re) ?? []) found.add(m);
  }
  // Longest first, so "2 500 zł" wins over a shorter overlap when marking the text.
  return [...found].filter((s) => s.length > 1).sort((a, b) => b.length - a.length);
}
