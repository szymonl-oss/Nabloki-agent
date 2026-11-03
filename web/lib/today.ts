// The "Today" screen: what waits for the person, what the agent did since yesterday,
// and where each campaign is, in one sentence each. Computed by code from the campaigns.
import type { Run } from "./agent/schemas";
import { capacity } from "./capacity";
import { decisionsFor, estimateMinutes, payment } from "./decisions";
import type { Workspace } from "./workspace";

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
    campaigns: runs.map((r) => ({
      id: r.id,
      name: r.campaigns.find((c) => !c.archived)?.name ?? r.brand?.name ?? r.input.url,
      client: r.clientId ? (clientNames.get(r.clientId) ?? null) : null,
      working: r.outreach ? !r.outreach.paused : false,
      ...campaignProgress(r, locale),
    })),
  };
}
