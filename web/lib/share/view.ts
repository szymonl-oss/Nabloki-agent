// What the agency's client sees: the plan without internal notes, emails, agency
// votes, risks or (optionally) money.
import { isRunning, type ClientFeedback, type Run } from "../agent/schemas";
import { buildReport } from "../results/policy";
import type { Workspace } from "../workspace";
import type { ShareLink } from "./index";
import { benchmarksFor } from "../benchmarks";
import { forecast as computeForecast, offerCurrency, type Forecast } from "../benchmarks/forecast";

export function shareView(run: Run, share: ShareLink, workspace: Workspace | null, forecast: Forecast | null = null) {
  const money = share.showPrices;
  // Items the agency already rejected never reach the client.
  const visible = <T extends { archived: boolean; vote: string | null }>(x: T) => !x.archived && x.vote !== "down";
  const feedback = (f: ClientFeedback | null | undefined) => (f ? { vote: f.vote, comment: f.comment, at: f.at } : null);
  const report = share.showResults && run.outreach ? buildReport(run) : null;

  return {
    agency: { name: workspace?.name ?? "", brandColor: workspace?.brandColor ?? "#8b5cf6", logoUrl: workspace?.logoUrl ?? null },
    locale: run.locale,
    showPrices: money,
    expiresAt: share.expiresAt,
    working: isRunning(run.status),
    brand: run.brand ? { name: run.brand.name, summary: run.brand.summary, audience: run.brand.audience.description, url: run.input.url } : null,
    campaigns: run.campaigns.filter(visible).map((c) => ({
      id: c.id,
      name: c.name,
      label: c.label,
      insight: c.insight,
      mechanic: c.mechanic,
      platforms: c.platforms,
      formats: c.formats,
      kpis: c.kpis,
      timeline: c.timeline,
      rationale: c.rationale,
      budget: money ? c.budget : null,
      clientFeedback: feedback(c.clientFeedback),
      creators: run.creators
        .filter((x) => x.campaignId === c.id && visible(x))
        .map((x) => ({
          id: x.id,
          name: x.name,
          tier: x.tier,
          niche: x.niche,
          profiles: x.profiles.map((p) => ({ platform: p.platform, url: p.url, handle: p.handle, followers: p.followers })),
          whyFit: x.whyFit,
          evidence: x.evidence.slice(0, 3),
          rate: money ? x.estimatedRate : null,
          clientFeedback: feedback(x.clientFeedback),
        })),
    })),
    /** Creator drafts the agency sent for the client's approval (newest first). */
    contentReviews: (run.outreach?.deals ?? [])
      .filter((d) => d.production?.clientReview)
      .map((d) => {
        const r = d.production!.clientReview!;
        return {
          dealId: d.id,
          creatorName: d.creatorName,
          campaignName: run.campaigns.find((c) => c.id === d.campaignId)?.name ?? "",
          submission: r.submission,
          at: r.at,
          status: r.status,
          comment: r.comment,
        };
      })
      .sort((a, b) => (a.status === "pending" ? 0 : 1) - (b.status === "pending" ? 0 : 1) || b.at.localeCompare(a.at)),
    /** The proposed budget and what it should bring, when the agency chose to show it. */
    offer:
      run.offer?.showToClient && forecast
        ? {
            budget: forecast.budget,
            currency: forecast.currency,
            creators: forecast.creators.length,
            byTier: forecast.byTier.map((t) => ({ tier: t.tier, count: t.count, spend: money ? t.spend : null })),
            views: forecast.views,
            cpm: money ? forecast.cpm : null,
            revenue: forecast.revenue,
            sources: forecast.basis.sources,
            salesFrom: forecast.basis.salesFrom,
          }
        : null,
    /** The agent's written summary of the results, when results are shown. */
    summary: share.showResults ? (run.outreach?.report?.text ?? null) : null,
    generatedAt: new Date().toISOString(),
    results: report
      ? {
          currency: report.currency,
          totals: { views: report.totals.views, orders: report.totals.orders, revenue: report.totals.revenue, published: report.totals.published, cost: money ? report.totals.cost : null, roas: money ? report.totals.roas : null },
          creators: report.creators.map((c) => ({ creatorName: c.creatorName, campaignName: c.campaignName, views: c.views, orders: c.orders, revenue: c.revenue, cost: money ? c.cost : null })),
        }
      : null,
  };
}
export type ShareView = ReturnType<typeof shareView>;

/** The same view for the agency's own PDF: no link involved, prices optional. */
export async function reportView(run: Run, workspace: Workspace | null, showPrices: boolean) {
  const now = new Date().toISOString();
  const share: ShareLink = {
    id: "report",
    runId: run.id,
    workspaceId: run.workspaceId ?? "",
    createdBy: "report",
    createdAt: now,
    expiresAt: now,
    showPrices,
    showResults: true,
    revoked: false,
    lastViewedAt: null,
  };
  return shareViewFor(run, share, workspace);
}

/** The forecast for the offer, computed from the agency's history at the time of viewing. */
export async function offerForecast(run: Run) {
  if (!run.offer) return null;
  return computeForecast(run, run.offer.budget, await benchmarksFor(run.workspaceId, offerCurrency(run)));
}

/** shareView with the offer's forecast filled in (when the agency shows it). */
export async function shareViewFor(run: Run, share: ShareLink, workspace: Workspace | null) {
  return shareView(run, share, workspace, run.offer?.showToClient ? await offerForecast(run) : null);
}

/** Whether the client may rate this item (it's on their page). */
export function canRate(run: Run, kind: "campaign" | "creator", id: string) {
  const list = kind === "campaign" ? run.campaigns : run.creators;
  const item = list.find((x) => x.id === id);
  if (!item || item.archived || item.vote === "down") return false;
  if (kind === "creator") {
    const campaign = run.campaigns.find((c) => c.id === (item as { campaignId: string }).campaignId);
    return Boolean(campaign && !campaign.archived && campaign.vote !== "down");
  }
  return true;
}
