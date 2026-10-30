// "What does this budget buy?": picks the plan's creators that fit the budget and
// estimates reach and sales from the agency's own history (market estimates where
// it has none). Ranges, not promises, and every number says where it came from.
import type { Run } from "../agent/schemas";
import { MIN_SAMPLES, type Benchmarks, type Tier } from "./index";

export type ForecastCreator = {
  id: string;
  name: string;
  tier: Tier;
  campaignName: string;
  cost: number;
  costSource: "estimate" | "agency" | "market";
  views: number;
  viewsSource: "profile" | "agency" | "market";
};

export type Forecast = {
  budget: number;
  currency: string;
  spend: number;
  creators: ForecastCreator[];
  byTier: { tier: Tier; count: number; spend: number }[];
  views: { low: number; mid: number; high: number };
  cpm: number | null;
  /** Revenue from discount codes; null until the agency has enough sales history. */
  revenue: { low: number; mid: number; high: number } | null;
  basis: {
    collaborations: number;
    withResults: number;
    marketTiers: Tier[];
    /** Where the numbers actually came from, for an honest footnote. */
    sources: ("cost_estimate" | "cost_agency" | "cost_market" | "views_profile" | "views_agency" | "views_market")[];
    /** Collaborations with sales behind the revenue range. */
    salesFrom: number | null;
  };
};

const round = (n: number, to = 100) => Math.round(n / to) * to;

export function forecast(run: Run, budget: number, b: Benchmarks): Forecast {
  const cur = b.currency;
  const campaigns = new Map(run.campaigns.filter((c) => !c.archived && c.vote !== "down").map((c) => [c.id, c]));
  // Liked creators first, then the best fits.
  const candidates = run.creators
    .filter((c) => !c.archived && c.vote !== "down" && campaigns.has(c.campaignId))
    .sort((a, z) => Number(z.vote === "up") - Number(a.vote === "up") || z.fitScore - a.fitScore);

  const marketTiers = new Set<Tier>();
  const picked: ForecastCreator[] = [];
  let spend = 0;
  for (const c of candidates) {
    const tb = b.tiers.find((t) => t.tier === c.tier)!;
    let cost: number;
    let costSource: ForecastCreator["costSource"];
    if (c.estimatedRate && c.estimatedRate.currency.toUpperCase() === cur && c.estimatedRate.max > 0) {
      cost = Math.round((c.estimatedRate.min + c.estimatedRate.max) / 2);
      costSource = "estimate";
    } else if (tb.typical) {
      cost = tb.typical.amount;
      costSource = tb.typical.source;
    } else continue;
    if (spend + cost > budget) continue;

    const profileViews = Math.max(0, ...c.profiles.map((p) => p.avgViews ?? 0));
    let views: number;
    let viewsSource: ForecastCreator["viewsSource"];
    if (profileViews > 0) {
      views = profileViews;
      viewsSource = "profile";
    } else if (tb.views && tb.views.n >= MIN_SAMPLES) {
      views = tb.views.median;
      viewsSource = "agency";
    } else {
      // Market views per tier (independent of currency).
      views = { nano: 3_000, micro: 15_000, mid: 60_000, macro: 250_000 }[c.tier];
      viewsSource = "market";
    }
    if (costSource === "market" || viewsSource === "market") marketTiers.add(c.tier);
    spend += cost;
    picked.push({ id: c.id, name: c.name, tier: c.tier, campaignName: campaigns.get(c.campaignId)!.name, cost, costSource, views, viewsSource });
  }

  const mid = picked.reduce((s, c) => s + c.views, 0);
  const roas = b.roas && b.roas.n >= MIN_SAMPLES ? b.roas : null;
  return {
    budget,
    currency: cur,
    spend,
    creators: picked,
    byTier: (["nano", "micro", "mid", "macro"] as const)
      .map((tier) => ({ tier, count: picked.filter((c) => c.tier === tier).length, spend: picked.filter((c) => c.tier === tier).reduce((s, c) => s + c.cost, 0) }))
      .filter((t) => t.count),
    // Posts vary a lot: a ±40% band is more honest than one number.
    views: { low: round(mid * 0.6, 1000), mid: round(mid, 1000), high: round(mid * 1.4, 1000) },
    cpm: mid > 0 ? Math.round((spend / mid) * 1000 * 10) / 10 : null,
    revenue: roas && spend > 0 ? { low: round(spend * roas.low), mid: round(spend * roas.median), high: round(spend * roas.high) } : null,
    basis: {
      collaborations: b.collaborations,
      withResults: b.withResults,
      marketTiers: [...marketTiers],
      sources: [...new Set(picked.flatMap((c) => [`cost_${c.costSource}` as const, `views_${c.viewsSource}` as const]))].sort(),
      salesFrom: roas ? roas.n : null,
    },
  };
}

/** The currency an offer for this campaign is in. */
export const offerCurrency = (run: Run) => run.offer?.currency ?? run.outreach?.settings.currency ?? run.campaigns.find((c) => !c.archived)?.budget.currency ?? "PLN";

/** A starting budget: the plan's "medium" budgets added up. */
export const defaultBudget = (run: Run) =>
  run.campaigns.filter((c) => !c.archived && c.vote !== "down" && c.budget.currency.toUpperCase() === offerCurrency(run).toUpperCase()).reduce((s, c) => s + c.budget.medium, 0) || 10_000;
