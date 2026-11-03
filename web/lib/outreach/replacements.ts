// When a conversation ends without a collaboration, the agent prepares who could take
// that place: same tier, best fit, never someone who opted out or is blacklisted. It only
// proposes; the person adds them to the conversations with a click.
import type { Creator, Run } from "../agent/schemas";
import { brandMemory, isOptedOut, type BrandMemory } from "../agent/memory";
import { updateRun, getRun } from "../store";
import type { Deal } from "./schemas";
import { now } from "./state";

const ENDED: Deal["status"][] = ["declined", "opted_out", "no_response"];

/** The best creator from the plan to take this deal's place, or null when nobody suitable is left. */
export function pickReplacement(run: Run, deal: Deal, memory: Pick<BrandMemory, "optedOut" | "blacklist" | "erased" | "suppressed" | "noRepeat"> | null): Creator | null {
  const o = run.outreach!;
  const taken = new Set([...o.deals.map((d) => d.creatorId), ...(o.replacements ?? []).map((r) => r.creatorId).filter(Boolean)]);
  const noRepeat = new Set((memory?.noRepeat ?? []).map((n) => n.toLowerCase()));
  const minFit = o.settings.minFit ?? 0;
  const candidates = run.creators.filter(
    (c) => !c.archived && c.vote !== "down" && c.fitScore >= minFit && !taken.has(c.id) && !noRepeat.has(c.name.toLowerCase()) && !(memory && isOptedOut(memory as BrandMemory, c)),
  );
  const rank = (c: Creator) => (c.tier === deal.tier ? 1000 : 0) + (c.campaignId === deal.campaignId ? 500 : 0) + (c.vote === "up" ? 200 : 0) + c.fitScore;
  return candidates.sort((a, b) => rank(b) - rank(a))[0] ?? null;
}

/** Prepares a replacement for every conversation that ended since the last pass. */
export async function proposeReplacements(runId: string) {
  const run = await getRun(runId);
  const o = run?.outreach;
  if (!run || !o) return;
  const pending = o.deals.filter((d) => ENDED.includes(d.status) && !(o.replacements ?? []).some((r) => r.forDealId === d.id && r.status !== "none"));
  if (!pending.length) return;
  const memory = await brandMemory(run.input.url, run.id, { workspaceId: run.workspaceId, clientId: run.clientId }).catch(() => null);
  await updateRun(runId, (r) => {
    const out = r.outreach!;
    out.replacements ??= [];
    for (const d of pending) {
      const pick = pickReplacement(r, d, memory);
      const existing = out.replacements.find((x) => x.forDealId === d.id);
      if (existing && existing.status !== "none") continue;
      if (!pick && existing) continue; // still nobody: the "find more" decision stays
      const entry = { forDealId: d.id, creatorId: pick?.id ?? null, status: pick ? ("proposed" as const) : ("none" as const), at: now().toISOString() };
      if (existing) Object.assign(existing, entry);
      else out.replacements.push(entry);
    }
  });
}
