// The "Today" screen: what waits for the person, what the agent did since yesterday,
// and where each campaign is, in one sentence each. Computed by code from the campaigns.
import type { Run } from "./agent/schemas";
import { capacity } from "./capacity";
import { decisionsFor, estimateMinutes, payment } from "./decisions";
import type { Workspace } from "./workspace";
import { convert } from "./markets";
import { buildReport } from "./results/policy";

const DAY = 24 * 60 * 60 * 1000;

type Counter = { kind: string; n: number };

/** "Sent 8 emails, 2 creators agreed…": the agent's work in the last day, most telling first. */
export function agentDidLines(runs: Run[], locale: "pl" | "en", now = Date.now()) {
  const pl = locale === "pl";
  const counts = new Map<string, number>();
  for (const r of runs) for (const e of r.outreach?.events ?? []) if (now - Date.parse(e.at) < DAY && !e.by) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
  const n = (k: string) => counts.get(k) ?? 0;
  const plural = (x: number, one: string, few: string, many: string) => (x === 1 ? one : x % 10 >= 2 && x % 10 <= 4 && (x % 100 < 10 || x % 100 >= 20) ? few : many);
  const lines: Counter[] = [
    { kind: "sent", n: n("sent") },
    { kind: "reply", n: n("reply") },
    { kind: "escalated", n: n("escalated") },
    { kind: "contract_accepted", n: n("contract_accepted") },
    { kind: "draft_received", n: n("draft_received") },
    { kind: "published", n: n("published") },
    { kind: "results_collected", n: n("results_collected") },
    { kind: "drafted", n: n("drafted") },
  ].filter((c) => c.n > 0);
  const text: Record<string, (x: number) => string> = pl
    ? {
        sent: (x) => `Wysłał ${x} ${plural(x, "wiadomość", "wiadomości", "wiadomości")} do twórców`,
        reply: (x) => `Przeczytał ${x} ${plural(x, "odpowiedź", "odpowiedzi", "odpowiedzi")} od twórców`,
        escalated: (x) => `${x} ${plural(x, "rozmowa czeka", "rozmowy czekają", "rozmów czeka")} na Twoje zdanie`,
        contract_accepted: (x) => `${x} ${plural(x, "twórca zaakceptował", "twórców zaakceptowało", "twórców zaakceptowało")} umowę`,
        draft_received: (x) => `Ocenił ${x} ${plural(x, "szkic", "szkice", "szkiców")} treści`,
        published: (x) => `${x} ${plural(x, "publikacja", "publikacje", "publikacji")} na profilach twórców`,
        results_collected: (x) => `Zebrał wyniki ${x} ${plural(x, "raz", "razy", "razy")}`,
        drafted: (x) => `Przygotował ${x} ${plural(x, "wiadomość", "wiadomości", "wiadomości")}`,
      }
    : {
        sent: (x) => `Sent ${x} message${x === 1 ? "" : "s"} to creators`,
        reply: (x) => `Read ${x} repl${x === 1 ? "y" : "ies"} from creators`,
        escalated: (x) => `${x} conversation${x === 1 ? " waits" : "s wait"} for your view`,
        contract_accepted: (x) => `${x} creator${x === 1 ? "" : "s"} accepted the agreement`,
        draft_received: (x) => `Reviewed ${x} draft${x === 1 ? "" : "s"}`,
        published: (x) => `${x} post${x === 1 ? "" : "s"} published`,
        results_collected: (x) => `Collected results ${x} time${x === 1 ? "" : "s"}`,
        drafted: (x) => `Drafted ${x} message${x === 1 ? "" : "s"}`,
      };
  return lines.slice(0, 5).map((c) => text[c.kind](c.n));
}

/** Where a campaign is: step X of 4 and one sentence. */
export function campaignProgress(run: Run, locale: "pl" | "en") {
  const pl = locale === "pl";
  const deals = run.outreach?.deals ?? [];
  const inTalks = deals.filter((d) => ["finding_contact", "ready", "contacted", "replied", "needs_you", "manual"].includes(d.status)).length;
  const agreed = deals.filter((d) => d.status === "agreed").length;
  const producing = deals.filter((d) => d.production && d.production.stage !== "published").length;
  const published = deals.filter((d) => d.production?.stage === "published").length;
  const creators = run.creators.filter((c) => !c.archived).length;
  if (!run.outreach) {
    return { step: 1, sentence: pl ? `Plan: ${run.campaigns.filter((c) => !c.archived).length} koncepcji i ${creators} twórców do wyboru.` : `Plan: ${run.campaigns.filter((c) => !c.archived).length} concepts and ${creators} creators to choose from.` };
  }
  if (published && !producing && !inTalks) {
    return { step: 4, sentence: pl ? `Wyniki: ${published} ${published === 1 ? "publikacja" : "publikacji"}, agent zbiera liczby.` : `Results: ${published} published, the agent collects the numbers.` };
  }
  if (producing || published) {
    return { step: 3, sentence: pl ? `Realizacja: ${producing} w toku (umowa, produkt, treść), ${published} opublikowanych.` : `Production: ${producing} in progress (agreement, product, content), ${published} published.` };
  }
  return { step: 2, sentence: pl ? `Rozmowy: ${inTalks} twórców w rozmowach, ${agreed} dogadanych.` : `Conversations: ${inTalks} creators in talks, ${agreed} agreed.` };
}

const forms = (n: number, one: string, few: string, many: string) => (n === 1 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? few : many);

/** What a campaign brought, by what it is measured on, in one sentence; null before anything is known. */
export function campaignEffect(run: Run, locale: "pl" | "en", opts: { cost?: boolean } = {}) {
  const withCost = opts.cost !== false;
  if (!run.outreach) return null;
  const r = buildReport(run);
  const x = r.totals;
  if (!x.published && !x.clicks && !x.conversions) return null;
  const pl = locale === "pl";
  const money = (n: number) => new Intl.NumberFormat(pl ? "pl-PL" : "en-GB", { style: "currency", currency: r.currency, maximumFractionDigits: 0 }).format(n);
  const count = (n: number) => new Intl.NumberFormat(pl ? "pl-PL" : "en-GB", { notation: n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
  // The agency's client never sees what creators were paid (like prices on the share page).
  const spent = x.cost && withCost ? (pl ? ` za ${money(x.cost)}` : ` for ${money(x.cost)}`) : "";
  const best = r.creators[0]?.creatorName;
  const bestPart = best && r.creators.length > 1 ? (pl ? ` Najlepiej: ${best}.` : ` Best: ${best}.`) : "";
  let main: string;
  if (r.goal === "signups") {
    const per = x.costPerConversion && withCost ? (pl ? ` (${money(x.costPerConversion)} za każdy)` : ` (${money(x.costPerConversion)} each)`) : "";
    main = pl
      ? `${x.conversions} ${forms(x.conversions, "zapis", "zapisy", "zapisów")} z linków twórców${spent}${per}, ${count(x.clicks)} ${forms(x.clicks, "kliknięcie", "kliknięcia", "kliknięć")}.`
      : `${x.conversions} sign-up${x.conversions === 1 ? "" : "s"} from creator links${spent}${per}, ${count(x.clicks)} click${x.clicks === 1 ? "" : "s"}.`;
  } else if (r.goal === "reach" || (!x.orders && !x.revenue)) {
    const per = x.cpm && withCost ? (pl ? ` (${money(x.cpm)} za 1000 osób)` : ` (${money(x.cpm)} per 1,000 people)`) : "";
    main = pl ? `${count(x.views)} wyświetleń${spent}${per}.` : `${count(x.views)} views${spent}${per}.`;
  } else {
    const roas = x.roas && withCost ? (pl ? `, zwrot ×${x.roas.toFixed(1).replace(".", ",")}` : `, return ×${x.roas.toFixed(1)}`) : "";
    main = pl
      ? `${x.orders} ${forms(x.orders, "zamówienie", "zamówienia", "zamówień")}, ${money(x.revenue)} sprzedaży${spent}${roas}.`
      : `${x.orders} order${x.orders === 1 ? "" : "s"}, ${money(x.revenue)} in sales${spent}${roas}.`;
  }
  return main + bestPart;
}

/** All campaigns together, in the first campaign currency: what was spent and what came of it. */
export function effectTotals(runs: Run[]) {
  const reports = runs.filter((r) => r.outreach).map(buildReport).filter((r) => r.totals.published || r.totals.clicks || r.totals.conversions);
  if (!reports.length) return null;
  const currency = reports[0].currency;
  const into = (n: number, from: string) => (from === currency ? n : (convert(n, from, currency) ?? 0));
  const t = { currency, spent: 0, revenue: 0, orders: 0, signups: 0, views: 0, published: 0 };
  for (const r of reports) {
    t.spent += into(r.totals.cost, r.currency);
    t.revenue += into(r.totals.revenue, r.currency);
    t.orders += r.totals.orders;
    t.signups += r.totals.conversions;
    t.views += r.totals.views;
    t.published += r.totals.published;
  }
  return t;
}

/**
 * The guided demo: five steps that show the whole product in a few minutes. Each step is
 * done when the campaign data says so, and links to where it happens.
 */
export function demoGuide(runs: Run[], ownPage: string | null) {
  const run = runs.find((r) => r.demo) ?? runs[0] ?? null;
  const deals = runs.flatMap((r) => r.outreach?.deals ?? []);
  const steps = [
    { id: "plan", done: runs.some((r) => r.campaigns.length > 0), href: ownPage ?? "/app?new=1" },
    { id: "handover", done: runs.some((r) => r.outreach), href: run ? `/app/${run.id}` : (ownPage ?? "/app") },
    { id: "approve", done: deals.some((d) => d.messages.some((m) => m.direction === "out" && m.status === "sent")), href: "/app/inbox?start=1" },
    { id: "reply", done: deals.some((d) => d.messages.some((m) => m.direction === "in")), href: run ? `/app/${run.id}?tab=deals` : "/app" },
    { id: "agree", done: deals.some((d) => d.status === "agreed"), href: "/app/inbox?start=1" },
  ];
  return { steps, next: steps.find((s) => !s.done)?.id ?? null };
}

/** Invoices waiting for a transfer, per currency, for the "To pay" line. */
function toPay(runs: Run[]) {
  const list = runs.flatMap((r) => (r.outreach?.deals ?? []).map((d) => payment(r, d)).filter((p) => p !== null));
  const totals = new Map<string, number>();
  for (const p of list) if (p.amount !== null && p.currency) totals.set(p.currency, (totals.get(p.currency) ?? 0) + p.amount);
  return { count: list.length, flagged: list.filter((p) => p.flags.length).length, totals: [...totals].map(([currency, amount]) => ({ currency, amount })) };
}

export function today(runs: Run[], clientNames: Map<string, string>, locale: "pl" | "en", now = Date.now(), opts: { demo?: boolean; ownPage?: string | null; workspace?: Pick<Workspace, "kind" | "timeBudgetMin"> | null } = {}) {
  const decisions = runs.flatMap((r) => decisionsFor(r, { locale }));
  decisions.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.since.localeCompare(b.since));
  return {
    waiting: { count: decisions.length, minutes: decisions.length ? estimateMinutes(decisions) : 0, top: decisions.slice(0, 3).map((d) => ({ summary: d.summary, key: d.key, urgent: d.urgent })) },
    agentDid: agentDidLines(runs, locale, now),
    work: capacity(runs, opts.workspace ?? null, now),
    toPay: toPay(runs),
    guide: opts.demo || runs.some((r) => r.demo) ? demoGuide(runs, opts.ownPage ?? null) : null,
    // The effect first: what the campaigns brought, before what they need.
    effect: effectTotals(runs),
    campaigns: runs.map((r) => ({
      id: r.id,
      name: r.campaigns.find((c) => !c.archived)?.name ?? r.brand?.name ?? r.input.url,
      client: r.clientId ? (clientNames.get(r.clientId) ?? null) : null,
      working: r.outreach ? !r.outreach.paused : false,
      ...campaignProgress(r, locale),
      effect: campaignEffect(r, locale),
    })),
  };
}
