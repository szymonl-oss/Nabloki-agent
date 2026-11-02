// What the agent remembers about a brand across campaigns: proven ambassadors,
// creators not worth repeating, and people who opted out (never contacted again).
import { blacklistFor, normalizeProfileUrl } from "../creators";
import { erasedFor, isErased } from "../privacy";
import { suppressedAddresses } from "../outreach/managed";
import { listRunsByWorkspace, listRunsForHost } from "../store";

export type BrandMemory = {
  ambassadors: { name: string; profileUrls: string[]; reasons: string[] }[];
  noRepeat: string[];
  optedOut: { name: string; email: string | null }[];
  /** The agency's blacklist (creator database): never proposed, never contacted. */
  blacklist: { name: string; urls: string[]; email: string | null }[];
  /** Hashed identifiers of creators whose data was erased on request (GDPR). */
  erased: Set<string>;
  /** Addresses that bounced or complained (managed mailbox): never mailed again. */
  suppressed?: Set<string>;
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
    return { ambassadors: [], noRepeat: [], optedOut: [], blacklist: await blacklistFor(scope.workspaceId), erased: await erasedFor(scope.workspaceId), suppressed: await suppressedAddresses() };
  }
  const byHost = (await listRunsForHost(host)).filter((r) => !scope.workspaceId || r.workspaceId === scope.workspaceId);
  const byClient = scope.workspaceId && scope.clientId ? await listRunsByWorkspace(scope.workspaceId, scope.clientId) : [];
  const runs = [...new Map([...byHost, ...byClient].map((r) => [r.id, r])).values()].filter((r) => r.id !== excludeRunId);
  const memory: BrandMemory = { ambassadors: [], noRepeat: [], optedOut: [], blacklist: await blacklistFor(scope.workspaceId), erased: await erasedFor(scope.workspaceId), suppressed: await suppressedAddresses() };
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

export function isOptedOut(memory: BrandMemory, creator: { name: string; profiles?: { url: string }[] }, email?: string | null) {
  const name = creator.name.toLowerCase();
  const urls = (creator.profiles ?? []).map((p) => normalizeProfileUrl(p.url));
  const mail = email?.toLowerCase();
  return (
    memory.optedOut.some((o) => o.name.toLowerCase() === name || (mail && o.email === mail)) ||
    memory.blacklist.some((b) => b.name.toLowerCase() === name || (mail && b.email === mail) || urls.some((u) => b.urls.includes(u))) ||
    isErased(memory.erased, creator, email) ||
    Boolean(mail && memory.suppressed?.has(mail))
  );
}
