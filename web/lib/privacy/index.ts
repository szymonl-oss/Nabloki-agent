// GDPR for the creators an agency works with: export everything about one person,
// erase it on request (and never contact them again), and drop data about people
// who were never contacted once a campaign has been inactive for RETENTION_DAYS.
import { createHash } from "node:crypto";
import type { Creator, Run } from "../agent/schemas";
import { getCreatorRecord, normalizeProfileUrl, type RosterEntry } from "../creators";
import { kvDelete, kvGet, kvList, kvSet } from "../kv";
import { forgetProfile } from "../agent/apidirect";
import type { Deal } from "../outreach/schemas";
import { listRunsByWorkspace, updateRun } from "../store";

const hash = (s: string) => createHash("sha256").update(s.trim().toLowerCase()).digest("hex");
const identifiers = (c: { name: string; profiles?: { url: string }[] }, email?: string | null) => [
  `name:${c.name}`,
  ...(c.profiles ?? []).map((p) => `url:${normalizeProfileUrl(p.url)}`),
  ...(email ? [`email:${email}`] : []),
];

function matches(entry: RosterEntry, c: Creator) {
  const urls = new Set(entry.profiles.map((p) => normalizeProfileUrl(p.url)));
  return c.name === entry.name || c.profiles.some((p) => urls.has(normalizeProfileUrl(p.url)));
}

/** Everything the agency holds about one creator, as JSON. */
export async function exportCreator(workspaceId: string, entry: RosterEntry) {
  const runs = await listRunsByWorkspace(workspaceId);
  const record = await getCreatorRecord(workspaceId, entry.key);
  return {
    exportedAt: new Date().toISOString(),
    creator: { name: entry.name, email: entry.email, profiles: entry.profiles, niches: entry.niches, tiers: entry.tiers },
    teamNotes: record ? { notes: record.notes, tags: record.tags, blacklisted: record.blacklisted, blacklistReason: record.blacklistReason } : null,
    campaigns: runs.flatMap((r) =>
      r.creators
        .filter((c) => matches(entry, c))
        .map((c) => {
          const deal = r.outreach?.deals.find((d) => d.creatorId === c.id);
          return {
            campaign: r.campaigns.find((x) => x.id === c.campaignId)?.name ?? "",
            brand: r.brand?.name ?? r.input.url,
            proposedAt: r.createdAt,
            whyFit: c.whyFit,
            evidence: c.evidence,
            estimatedRate: c.estimatedRate,
            conversation: deal
              ? {
                  status: deal.status,
                  email: deal.email,
                  emailSource: deal.emailSource,
                  agreedRate: deal.agreedRate,
                  messages: deal.messages.map((m) => ({ direction: m.direction, subject: m.subject, body: m.body, sentAt: m.sentAt, createdAt: m.createdAt })),
                  shippingAddress: deal.production?.address ?? null,
                  contract: deal.production?.contract?.text ?? null,
                  publishedUrl: deal.production?.publishedUrl ?? null,
                  invoice: deal.production?.results?.invoice ?? null,
                }
              : null,
          };
        }),
    ),
  };
}

const ERASED = "Usunięty twórca";

function eraseDeal(d: Deal) {
  d.creatorName = ERASED;
  d.email = null;
  d.emailSource = null;
  d.escalation = null;
  d.notes = [];
  d.messages = d.messages.map((m) => ({ ...m, subject: "", body: "[usunięte na prośbę osoby]" }));
  if (d.production) {
    d.production.address = null;
    d.production.contract = d.production.contract ? { ...d.production.contract, text: "" } : null;
    d.production.reviews = d.production.reviews.map((r) => ({ ...r, submission: "", feedback: "" }));
    d.production.clientReview = null;
  }
}

/** Erases a creator across the agency's campaigns and remembers (as hashes) never to contact them again. */
export async function eraseCreator(workspaceId: string, entry: RosterEntry) {
  const at = new Date().toISOString();
  for (const id of identifiers(entry, entry.email)) await kvSet("erasures", `${workspaceId}:${hash(id)}`, { workspaceId, hash: hash(id), at });
  let touched = 0;
  const dealIds: string[] = [];
  for (const run of await listRunsByWorkspace(workspaceId)) {
    const ids = run.creators.filter((c) => matches(entry, c)).map((c) => c.id);
    if (!ids.length) continue;
    touched++;
    for (const d of run.outreach?.deals ?? []) if (ids.includes(d.creatorId)) dealIds.push(d.id);
    await updateRun(run.id, (r) => {
      for (const c of r.creators) {
        if (!ids.includes(c.id)) continue;
        Object.assign(c, { name: ERASED, profiles: [], evidence: [], whyFit: "", niche: "", risks: [], country: null, archived: true });
      }
      for (const d of r.outreach?.deals ?? []) if (ids.includes(d.creatorId)) eraseDeal(d);
    });
  }
  // What we cached from their social profiles goes too.
  for (const p of entry.profiles) await forgetProfile(p.url).catch(() => {});
  // Their portal link stops working. An uploaded invoice stays: accounting law requires keeping it.
  for (const dealId of dealIds) await kvDelete("creatorPortals", dealId);
  await kvDelete("creatorNotes", `${workspaceId}:${entry.key}`);
  return { campaigns: touched };
}

/** Hashed identifiers of erased creators, so the agent never proposes or contacts them again. */
export async function erasedFor(workspaceId: string | undefined) {
  if (!workspaceId) return new Set<string>();
  return new Set((await kvList<{ workspaceId: string; hash: string }>("erasures")).filter((e) => e.workspaceId === workspaceId).map((e) => e.hash));
}

export function isErased(erased: Set<string>, c: { name: string; profiles?: { url: string }[] }, email?: string | null) {
  return erased.size > 0 && identifiers(c, email).some((id) => erased.has(hash(id)));
}

export const retentionDays = () => Number(process.env.RETENTION_DAYS ?? 180);

/** Creators who were never contacted, in campaigns inactive for longer than the retention period. */
export function staleCreators(run: Run, now = Date.now()) {
  if (Date.parse(run.updatedAt) > now - retentionDays() * 86_400_000) return [];
  const withDeal = new Set((run.outreach?.deals ?? []).map((d) => d.creatorId));
  return run.creators.filter((c) => !withDeal.has(c.id));
}

/** Once a day: removes stale creators from inactive campaigns. */
export async function retentionSweep(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  if (await kvGet("retention", day)) return 0;
  await kvSet("retention", day, { at: now.toISOString() });
  const { getRun, listAllRunIds } = await import("../store");
  let removed = 0;
  for (const id of await listAllRunIds()) {
    const run = await getRun(id);
    if (!run) continue;
    const stale = new Set(staleCreators(run, now.getTime()).map((c) => c.id));
    if (!stale.size) continue;
    removed += stale.size;
    await updateRun(
      id,
      (r) => {
        r.creators = r.creators.filter((c) => !stale.has(c.id));
      },
      { touch: false },
    );
  }
  return removed;
}
