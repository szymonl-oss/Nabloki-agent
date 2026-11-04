// Pure: ranking creators by what their collaborations brought (used in the browser too).
import type { CollaborationLabel } from "../results/schemas";
export type { RosterEntry } from "./index";
import type { RosterEntry } from "./index";

export type CreatorResults = { collaborations: number; currency: string; cost: number; revenue: number; conversions: number; views: number; roas: number | null };

const LABEL_WEIGHT: Record<CollaborationLabel, number> = { ambassador: 3, one_off: 2, no_repeat: 0 };

/** For "best results first": the agent's rating, then sales per money spent, then reach per money. */
export function resultScore(e: Pick<RosterEntry, "label" | "results">) {
  const r = e.results;
  if (!r) return -1;
  const weight = e.label ? LABEL_WEIGHT[e.label] : 1;
  const reach = r.cost > 0 ? Math.min(r.views / r.cost, 999) / 1000 : 0;
  return weight * 100 + Math.min(r.roas ?? 0, 50) + reach;
}
