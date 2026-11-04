// Learning from results: after a campaign the agent proposes the next one with the creators
// who brought the most (by the campaign's own goal), and without the ones not worth repeating.
// Pure: the decision card in the browser uses it too.
import type { Creator, Run } from "./agent/schemas";
import { buildReport } from "./results/policy";

/** Who to invite again and who to leave out, from the report's numbers and the agent's ratings. */
export function repeatPlan(run: Run, max = 3) {
  const report = buildReport(run);
  const deals = run.outreach?.deals ?? [];
  const labelOf = (dealId: string) => deals.find((d) => d.id === dealId)?.production?.results?.rating?.label ?? null;
  const seen = new Set<string>();
  const best = report.creators
    .filter((c) => labelOf(c.dealId) !== "no_repeat" && !seen.has(c.dealId) && seen.add(c.dealId))
    .slice(0, max)
    .map((c) => deals.find((d) => d.id === c.dealId)!)
    .filter(Boolean);
  const skip = deals.filter((d) => d.production?.results?.rating?.label === "no_repeat").map((d) => d.creatorName);
  return { best, skip, goal: report.goal };
}

export function repeatBrief(run: Run, plan: ReturnType<typeof repeatPlan>) {
  const pl = run.locale === "pl";
  const name = run.campaigns.find((c) => !c.archived)?.name ?? run.brand?.name ?? "";
  const best = plan.best.map((d) => d.creatorName).join(", ");
  const lines = pl
    ? [`Kolejna kampania po „${name}”.`, best ? `Najlepiej zadziałali: ${best}. Zaproponuj podobnych twórców.` : "", plan.skip.length ? `Nie proponuj: ${plan.skip.join(", ")}.` : ""]
    : [`The next campaign after "${name}".`, best ? `Worked best: ${best}. Propose similar creators.` : "", plan.skip.length ? `Don't propose: ${plan.skip.join(", ")}.` : ""];
  return [run.input.brief, lines.filter(Boolean).join(" ")].filter(Boolean).join("\n\n");
}

/** Puts the proven creators into the new plan, already liked, so starting takes one click. */
export function withSeeds(r: Run, from: Creator[], newId: () => string) {
  const campaign = r.campaigns.find((c) => !c.archived);
  if (!campaign) return;
  for (const c of from) {
    const there = r.creators.find((x) => !x.archived && x.name === c.name);
    if (there) there.vote = "up";
    else r.creators.unshift({ ...c, id: newId(), campaignId: campaign.id, round: r.round, archived: false, vote: "up", reason: null, clientFeedback: null });
  }
}
