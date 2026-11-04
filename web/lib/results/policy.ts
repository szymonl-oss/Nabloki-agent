// All numbers in reports are computed here, in code. The model only narrates them.
import { goalOf } from "../rewards";
import type { Run } from "../agent/schemas";
import type { Deal } from "../outreach/schemas";
import type { CollaborationLabel, CreatorReport, Results, ResultSnapshot, RunReport } from "./schemas";

export const CHECKPOINT_DAYS = [1, 7, 30] as const;
export const STATS_REQUEST_DAY = 7;

const latest = (snaps: ResultSnapshot[], key: keyof ResultSnapshot) => {
  for (let i = snaps.length - 1; i >= 0; i--) {
    const v = snaps[i][key];
    if (typeof v === "number") return v;
  }
  return null;
};

/** Views: best of what's reported (API beats creator-reported for the same metric only if newer). */
export function dealMetrics(results: Results) {
  return {
    views: latest(results.snapshots, "views"),
    likes: latest(results.snapshots, "likes"),
    comments: latest(results.snapshots, "comments"),
    orders: latest(results.snapshots.filter((s) => s.source === "shopify"), "orders"),
    revenue: latest(results.snapshots.filter((s) => s.source === "shopify"), "revenue"),
  };
}

/** What the collaboration cost: the agreed fee, or the commission worked out for an affiliate. */
export function dealCost(deal: Deal, results?: Results | null) {
  return deal.agreedRate?.amount ?? (results ?? deal.production?.results)?.commission?.amount ?? 0;
}

/** Rates a finished collaboration: results for the money, plus how smooth it was. */
export function rateCollaboration(deal: Deal, results: Results, locale: "pl" | "en"): NonNullable<Results["rating"]> {
  const pl = locale === "pl";
  const m = dealMetrics(results);
  const cost = dealCost(deal);
  const reasons: string[] = [];
  let score = 50;

  if (m.revenue !== null && cost > 0) {
    const roas = m.revenue / cost;
    if (roas >= 2) {
      score += 30;
      reasons.push(pl ? `Zwrot ${roas.toFixed(1)}× kosztu` : `Returned ${roas.toFixed(1)}× the cost`);
    } else if (roas >= 1) {
      score += 10;
      reasons.push(pl ? `Zwrócił koszt (${roas.toFixed(1)}×)` : `Paid back its cost (${roas.toFixed(1)}×)`);
    } else {
      score -= 15;
      reasons.push(pl ? `Sprzedaż poniżej kosztu (${roas.toFixed(1)}×)` : `Sales below cost (${roas.toFixed(1)}×)`);
    }
  } else if (m.orders !== null && m.orders > 0) {
    score += 10;
    reasons.push(pl ? `${m.orders} zamówień z kodu` : `${m.orders} orders from the code`);
  }
  if (m.views !== null && cost > 0) {
    const cpm = (cost / m.views) * 1000;
    if (cpm < 30) {
      score += 10;
      reasons.push(pl ? `Tani zasięg (CPM ${cpm.toFixed(0)})` : `Cheap reach (CPM ${cpm.toFixed(0)})`);
    }
  }
  const p = deal.production;
  const changeRounds = p?.reviews.filter((r) => r.verdict === "changes").length ?? 0;
  if (changeRounds >= 2) {
    score -= 10;
    reasons.push(pl ? "Dużo poprawek treści" : "Many content revisions");
  } else if (changeRounds === 0 && p?.reviews.length) {
    score += 5;
    reasons.push(pl ? "Treść zatwierdzona od razu" : "Content approved first time");
  }
  if (p?.task?.kind === "overdue") {
    score -= 10;
    reasons.push(pl ? "Spóźniony szkic" : "Late draft");
  }
  score = Math.max(0, Math.min(100, score));
  const label: CollaborationLabel = score >= 70 ? "ambassador" : score >= 45 ? "one_off" : "no_repeat";
  return { score, label, reasons };
}

export function buildReport(run: Run): RunReport {
  const o = run.outreach;
  const currency = o?.settings.currency ?? "PLN";
  const creators: CreatorReport[] = [];
  for (const deal of o?.deals ?? []) {
    // An ambassador's earlier months count too, one row per month.
    const months = deal.production?.pastResults ?? [];
    const periods = [...months.map((x) => ({ r: x.results, label: ` (${x.cycle})` })), ...(deal.production?.results ? [{ r: deal.production.results, label: months.length ? ` (${deal.production.cycle ?? months.length + 1})` : "" }] : [])];
    for (const [i, { r, label }] of periods.entries()) {
      // The creator's link counts across months: shown once, on the latest month.
      const tracking = i === periods.length - 1 ? deal.tracking : null;
      const m = dealMetrics(r);
      const cost = dealCost(deal, r);
      creators.push({
        dealId: deal.id,
        creatorName: `${deal.creatorName}${label}`,
        campaignName: run.campaigns.find((c) => c.id === deal.campaignId)?.name ?? "",
        cost,
        views: m.views,
        orders: m.orders,
        revenue: m.revenue,
        cpm: m.views && cost ? (cost / m.views) * 1000 : null,
        cpa: m.orders && cost ? cost / m.orders : null,
        roas: m.revenue !== null && cost ? m.revenue / cost : null,
        clicks: tracking ? tracking.clicks : null,
        conversions: tracking ? tracking.conversions : null,
        costPerConversion: tracking?.conversions && cost ? cost / tracking.conversions : null,
        label: r.rating?.label ?? null,
      });
    }
  }
  const sum = (k: "cost" | "views" | "orders" | "revenue" | "clicks" | "conversions") => creators.reduce((a, c) => a + (c[k] ?? 0), 0);
  const cost = sum("cost");
  const orders = sum("orders");
  const revenue = sum("revenue");
  const views = sum("views");
  const conversions = sum("conversions");
  const goal = o ? goalOf(o.settings) : "sales";
  // Best first, by what the campaign is measured on.
  const score = (c: CreatorReport) => (goal === "signups" ? -(c.costPerConversion ?? Infinity) : goal === "reach" ? -(c.cpm ?? Infinity) : (c.roas ?? -1));
  return {
    currency,
    goal,
    creators: creators.sort((a, b) => score(b) - score(a)),
    totals: {
      cost,
      views,
      orders,
      revenue,
      cpa: orders ? cost / orders : null,
      roas: cost ? revenue / cost : null,
      published: creators.length,
      clicks: sum("clicks"),
      conversions,
      costPerConversion: conversions ? cost / conversions : null,
      cpm: views && cost ? (cost / views) * 1000 : null,
    },
  };
}

/** Parses numbers like "48 200", "48,2 tys.", "48.2K", "1,2 mln" from creator-reported stats. */
export function parseCount(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/ /g, " ");
  const m = /^([\d\s.,]+)\s*(k|tys\.?|m|mln|mio)?/.exec(s);
  if (!m) return null;
  let num = m[1].replace(/\s/g, "");
  const mult = m[2] ? (/^(k|tys)/.test(m[2]) ? 1_000 : 1_000_000) : 1;
  if (mult > 1) num = num.replace(",", ".");
  else num = num.replace(/[.,](?=\d{3}\b)/g, "").replace(",", ".");
  const n = Number(num);
  return Number.isFinite(n) ? Math.round(n * mult) : null;
}
