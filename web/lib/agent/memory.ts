// What the agent remembers about a brand across campaigns: proven ambassadors,
// creators not worth repeating, and people who opted out (never contacted again).
import { listRunsByWorkspace, listRunsForHost } from "../store";

export type BrandMemory = {
  ambassadors: { name: string; profileUrls: string[]; reasons: string[] }[];
  noRepeat: string[];
  optedOut: { name: string; email: string | null }[];
};

/**
 * Memory is kept within one agency: another agency working for the same brand
 * doesn't see these ratings. With a client, its campaigns count even if the
 * website address changed.
 */
export async function brandMemory(
  url: string,
  excludeRunId?: string,
  scope: { workspaceId?: string; clientId?: string } = {},
): Promise<BrandMemory> {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return { ambassadors: [], noRepeat: [], optedOut: [] };
  }
  const byHost = (await listRunsForHost(host)).filter((r) => !scope.workspaceId || r.workspaceId === scope.workspaceId);
  const byClient = scope.workspaceId && scope.clientId ? await listRunsByWorkspace(scope.workspaceId, scope.clientId) : [];
  const runs = [...new Map([...byHost, ...byClient].map((r) => [r.id, r])).values()].filter((r) => r.id !== excludeRunId);
  const memory: BrandMemory = { ambassadors: [], noRepeat: [], optedOut: [] };
  const seen = new Set<string>();
  for (const run of runs) {
    for (const deal of run.outreach?.deals ?? []) {
      const key = deal.creatorName.toLowerCase();
      if (deal.status === "opted_out") memory.optedOut.push({ name: deal.creatorName, email: deal.email });
      const rating = deal.production?.results?.rating;
      if (!rating || seen.has(key)) continue;
      seen.add(key);
      if (rating.label === "ambassador") {
        const creator = run.creators.find((c) => c.id === deal.creatorId);
        memory.ambassadors.push({ name: deal.creatorName, profileUrls: creator?.profiles.map((p) => p.url) ?? [], reasons: rating.reasons });
      } else if (rating.label === "no_repeat") {
        memory.noRepeat.push(deal.creatorName);
      }
    }
  }
  return memory;
}

export function isOptedOut(memory: BrandMemory, creator: { name: string }, email?: string | null) {
  return memory.optedOut.some((o) => o.name.toLowerCase() === creator.name.toLowerCase() || (email && o.email === email.toLowerCase()));
}
