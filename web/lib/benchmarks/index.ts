// What creators actually cost this agency, and what they delivered, computed from its
// own collaborations. Where the agency has too little history, a rough market estimate
// fills in, always labelled as such. All numbers come from code, not from the model.
import { CREATOR_TIERS, type Platform, type Run } from "../agent/schemas";
import { dealMetrics } from "../results/policy";
import { listRunsByWorkspace } from "../store";
import { convert, homeCountry, marketOf, roundMoney } from "../markets";

export type Tier = (typeof CREATOR_TIERS)[number];
export type Spread = { n: number; low: number; median: number; high: number };

/** Below this many agreed fees we lean on the market estimate. */
export const MIN_SAMPLES = 3;

// Rough per-post fees and typical views on the Polish market (PLN), the original reference.
// Other markets scale it by their fee level (lib/markets) and convert at rough static rates.
const MARKET_PLN: Record<Tier, { low: number; median: number; high: number; views: number }> = {
  nano: { low: 300, median: 600, high: 1000, views: 3_000 },
  micro: { low: 800, median: 1_500, high: 3_000, views: 15_000 },
  mid: { low: 3_000, median: 6_000, high: 10_000, views: 60_000 },
  macro: { low: 10_000, median: 20_000, high: 40_000, views: 250_000 },
};
const PL_FACTOR = marketOf("PL").feeFactor;

/** A rough market fee for a tier in a currency, for the market of `country` (by default the currency's home market). */
export function marketRate(tier: Tier, currency: string, country?: string | null) {
  const target = marketOf(country ?? homeCountry(currency));
  const m = MARKET_PLN[tier];
  const at = (pln: number) => {
    const usdUs = (convert(pln, "PLN", "USD") ?? 0) / PL_FACTOR;
    const local = convert(usdUs * target.feeFactor, "USD", currency);
    return local === null ? null : roundMoney(local, currency);
  };
  const low = at(m.low);
  const median = at(m.median);
  const high = at(m.high);
  if (low === null || median === null || high === null) return null;
  return { low, median, high, views: m.views };
}

function spread(values: number[], round = (n: number) => Math.round(n)): Spread | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const at = (q: number) => {
    const i = (s.length - 1) * q;
    const lo = Math.floor(i);
    return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo);
  };
  return { n: s.length, low: round(at(0.25)), median: round(at(0.5)), high: round(at(0.75)) };
}

export type Sample = { tier: Tier; platform: Platform | null; niche: string; currency: string; agreed: number | null; asked: number | null; views: number | null; orders: number | null; revenue: number | null; cost: number };

/** One row per collaboration the agency negotiated. */
export function samplesOf(runs: Run[]): Sample[] {
  const out: Sample[] = [];
  for (const run of runs) {
    for (const deal of run.outreach?.deals ?? []) {
      const creator = run.creators.find((c) => c.id === deal.creatorId);
      const agreed = deal.status === "agreed" || deal.production ? deal.agreedRate : null;
      const asked = deal.proposedRate;
      if (!agreed && !asked) continue;
      const m = deal.production?.results ? dealMetrics(deal.production.results) : null;
      out.push({
        tier: deal.tier,
        platform: creator?.profiles[0]?.platform ?? null,
        niche: creator?.niche ?? "",
        currency: (agreed ?? asked)!.currency.toUpperCase(),
        agreed: agreed?.amount ?? null,
        asked: asked?.amount ?? null,
        views: m?.views ?? null,
        orders: m?.orders ?? null,
        revenue: m?.revenue ?? null,
        cost: agreed?.amount ?? 0,
      });
    }
  }
  return out;
}

export type TierBenchmark = {
  tier: Tier;
  agreed: Spread | null;
  asked: Spread | null;
  market: { low: number; median: number; high: number } | null;
  views: Spread | null;
  cpm: Spread | null;
  roas: Spread | null;
  /** What to use as "the typical fee": the agency's own when it has enough, else the market's. */
  typical: { amount: number; source: "agency" | "market" } | null;
};

export type Benchmarks = {
  currency: string;
  platform: Platform | null;
  tiers: TierBenchmark[];
  /** Revenue ÷ fee across all tiers (sales from discount codes). */
  roas: Spread | null;
  collaborations: number;
  withResults: number;
  currencies: string[];
};

export function computeBenchmarks(samples: Sample[], currency: string, platform: Platform | null = null): Benchmarks {
  const cur = currency.toUpperCase();
  const pool = samples.filter((s) => s.currency === cur && (!platform || s.platform === platform));
  const tiers = CREATOR_TIERS.map((tier): TierBenchmark => {
    const rows = pool.filter((s) => s.tier === tier);
    const agreed = spread(rows.flatMap((s) => (s.agreed !== null ? [s.agreed] : [])));
    const market = marketRate(tier, cur);
    const withViews = rows.filter((s) => s.views && s.cost > 0);
    const withSales = rows.filter((s) => s.revenue !== null && s.cost > 0);
    return {
      tier,
      agreed,
      asked: spread(rows.flatMap((s) => (s.asked !== null ? [s.asked] : []))),
      market: market ? { low: market.low, median: market.median, high: market.high } : null,
      views: spread(rows.flatMap((s) => (s.views ? [s.views] : []))),
      cpm: spread(withViews.map((s) => (s.cost / s.views!) * 1000)),
      roas: spread(
        withSales.map((s) => s.revenue! / s.cost),
        (n) => Math.round(n * 100) / 100,
      ),
      typical: agreed && agreed.n >= MIN_SAMPLES ? { amount: agreed.median, source: "agency" } : market ? { amount: market.median, source: "market" } : null,
    };
  });
  return {
    currency: cur,
    platform,
    tiers,
    roas: spread(
      pool.filter((s) => s.revenue !== null && s.cost > 0).map((s) => s.revenue! / s.cost),
      (n) => Math.round(n * 100) / 100,
    ),
    collaborations: pool.filter((s) => s.agreed !== null).length,
    withResults: pool.filter((s) => s.views !== null || s.revenue !== null).length,
    currencies: [...new Set(samples.map((s) => s.currency))].sort(),
  };
}

export async function benchmarksFor(workspaceId: string | undefined, currency: string, platform: Platform | null = null) {
  const runs = workspaceId ? await listRunsByWorkspace(workspaceId) : [];
  return computeBenchmarks(samplesOf(runs), currency, platform);
}

/** One line for the negotiator: what's normal for this tier, so it aims for a fair fee. */
export function rateHint(b: Benchmarks, tier: Tier) {
  const t = b.tiers.find((x) => x.tier === tier);
  if (!t) return null;
  if (t.agreed && t.agreed.n >= MIN_SAMPLES) {
    return `This agency usually agrees ${t.agreed.median} ${b.currency} per post with ${tier} creators (middle half ${t.agreed.low}-${t.agreed.high}, from ${t.agreed.n} collaborations).`;
  }
  return t.market ? `Rough market rate for ${tier} creators: ${t.market.low}-${t.market.high} ${b.currency} per post (estimate, not the agency's own data).` : null;
}

/** Suggested negotiation limits: the upper end of what the agency pays, or of the market. */
export function suggestedLimits(b: Benchmarks): Record<Tier, number> | null {
  const out = {} as Record<Tier, number>;
  for (const t of b.tiers) {
    const v = t.agreed && t.agreed.n >= MIN_SAMPLES ? t.agreed.high : t.market?.median;
    if (v === undefined) return null;
    out[t.tier] = Math.round(v / 50) * 50;
  }
  return out;
}
