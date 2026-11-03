import { isRunning, type Run } from "./agent/schemas";
import { decisionsFor } from "./decisions";

/** What lists and dashboards show about a campaign. */
export function runSummary(r: Run) {
  return {
    id: r.id,
    clientId: r.clientId ?? null,
    url: r.input.url,
    brief: r.input.brief.slice(0, 200),
    brand: r.brand?.name ?? null,
    status: r.status,
    working: isRunning(r.status),
    round: r.round,
    campaigns: r.campaigns.filter((c) => !c.archived).length,
    creators: r.creators.filter((c) => !c.archived).length,
    deals: r.outreach?.deals.length ?? 0,
    agreed: r.outreach?.deals.filter((d) => d.status === "agreed").length ?? 0,
    published: r.outreach?.deals.filter((d) => d.production?.stage === "published").length ?? 0,
    needsYou: decisionsFor(r, { locale: r.locale }).length,
    attention: decisionsFor(r, { locale: r.locale }).slice(0, 5).map((d) => d.title),
    demo: r.demo,
    updatedAt: r.updatedAt,
  };
}
export type RunSummary = ReturnType<typeof runSummary>;
