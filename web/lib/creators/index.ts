// The agency's creator database: every creator it has proposed or worked with,
// across all clients, merged by profile URL or email, plus the team's notes, tags
// and blacklist (which the agent respects when finding and contacting creators).
import { createHash, randomUUID } from "node:crypto";
import type { Creator, Run } from "../agent/schemas";
import type { CollaborationLabel } from "../results/schemas";
import type { Deal } from "../outreach/schemas";
import { kvGet, kvList, kvSet } from "../kv";
import { listRunsByWorkspace } from "../store";
import { listClients } from "../workspace";
import { buildReport } from "../results/policy";
import { convert } from "../markets";

export type CreatorNote = { id: string; by: string; at: string; text: string };

/** What the team adds to a creator (stored per agency). */
export type CreatorRecord = {
  workspaceId: string;
  key: string;
  name: string;
  urls: string[];
  email: string | null;
  tags: string[];
  notes: CreatorNote[];
  blacklisted: boolean;
  blacklistReason: string | null;
  updatedAt: string;
};

export type Appearance = {
  runId: string;
  clientId: string | null;
  clientName: string | null;
  campaignName: string;
  at: string;
  vote: Creator["vote"];
  dealId: string | null;
  dealStatus: Deal["status"] | null;
  fee: { amount: number; currency: string } | null;
  label: CollaborationLabel | null;
  roas: number | null;
  published: boolean;
};

export type RosterEntry = {
  key: string;
  name: string;
  profiles: Creator["profiles"];
  tiers: Creator["tier"][];
  niches: string[];
  email: string | null;
  clients: { id: string; name: string }[];
  appearances: Appearance[];
  worked: boolean;
  label: CollaborationLabel | null;
  lastAt: string;
  tags: string[];
  blacklisted: boolean;
  notes: number;
  /** What their published collaborations brought, all campaigns together (in the first currency). */
  results: CreatorResults | null;
};

export { resultScore, type CreatorResults } from "./score";
import type { CreatorResults } from "./score";

const norm = (url: string) => url.trim().toLowerCase().replace(/^https?:\/\/(www\.)?/, "").replace(/\/+$/, "");
const keysOf = (c: Creator, email: string | null) => [...c.profiles.map((p) => `url:${norm(p.url)}`), ...(email ? [`email:${email.toLowerCase()}`] : []), ...(c.profiles.length ? [] : [`name:${c.name.toLowerCase()}`])];
const idFor = (k: string) => createHash("sha256").update(k).digest("base64url").slice(0, 16);
const recordId = (workspaceId: string, key: string) => `${workspaceId}:${key}`;

function roasOf(deal: Deal | undefined) {
  const r = deal?.production?.results;
  const fee = deal?.agreedRate?.amount ?? 0;
  const revenue = r?.snapshots.reduce((a, s) => Math.max(a, s.revenue ?? 0), 0) ?? 0;
  return r && fee > 0 && revenue > 0 ? Math.round((revenue / fee) * 10) / 10 : null;
}

export async function buildRoster(workspaceId: string): Promise<RosterEntry[]> {
  const [runs, clients, records] = await Promise.all([listRunsByWorkspace(workspaceId), listClients(workspaceId), listCreatorRecords(workspaceId)]);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  const byKey = new Map<string, RosterEntry>();
  const entries: RosterEntry[] = [];

  // Oldest first, so a creator's id stays the same as more campaigns mention them.
  for (const run of [...runs].sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
    const report = run.outreach ? buildReport(run) : null;
    const rows = new Map<string, NonNullable<typeof report>["creators"]>();
    for (const c of report?.creators ?? []) rows.set(c.dealId, [...(rows.get(c.dealId) ?? []), c]);
    for (const c of run.creators) {
      const deal = run.outreach?.deals.find((d) => d.creatorId === c.id);
      if (c.archived && !deal) continue; // rejected proposals that never went anywhere
      const keys = keysOf(c, deal?.email ?? null);
      let entry = keys.map((k) => byKey.get(k)).find(Boolean);
      if (!entry) {
        entry = { key: idFor(keys[0]), name: c.name, profiles: [], tiers: [], niches: [], email: null, clients: [], appearances: [], worked: false, label: null, lastAt: run.createdAt, tags: [], blacklisted: false, notes: 0, results: null };
        entries.push(entry);
      }
      for (const k of keys) byKey.set(k, entry);
      for (const p of c.profiles) if (!entry.profiles.some((x) => norm(x.url) === norm(p.url))) entry.profiles.push(p);
      if (!entry.tiers.includes(c.tier)) entry.tiers.push(c.tier);
      if (c.niche && !entry.niches.includes(c.niche)) entry.niches.push(c.niche);
      entry.email ??= deal?.email ?? null;
      const clientName = (run.clientId && names.get(run.clientId)) || null;
      if (run.clientId && clientName && !entry.clients.some((x) => x.id === run.clientId)) entry.clients.push({ id: run.clientId, name: clientName });
      const label = deal?.production?.results?.rating?.label ?? null;
      entry.appearances.push({
        runId: run.id,
        clientId: run.clientId ?? null,
        clientName,
        campaignName: run.campaigns.find((x) => x.id === c.campaignId)?.name ?? "",
        at: run.createdAt,
        vote: c.vote,
        dealId: deal?.id ?? null,
        dealStatus: deal?.status ?? null,
        fee: deal?.agreedRate ?? deal?.proposedRate ?? null,
        label,
        roas: roasOf(deal),
        published: deal?.production?.stage === "published",
      });
      // Real results: every published period of this collaboration.
      for (const row of (deal && rows.get(deal.id)) ?? []) {
        const cur = report!.currency;
        const into = (n: number) => (entry.results && entry.results.currency !== cur ? (convert(n, cur, entry.results.currency) ?? 0) : n);
        const res: CreatorResults = entry.results ?? { collaborations: 0, currency: cur, cost: 0, revenue: 0, conversions: 0, views: 0, roas: null };
        res.collaborations += 1;
        res.cost += into(row.cost);
        res.revenue += into(row.revenue ?? 0);
        res.conversions += row.conversions ?? 0;
        res.views += row.views ?? 0;
        res.roas = res.cost > 0 && res.revenue > 0 ? Math.round((res.revenue / res.cost) * 10) / 10 : null;
        entry.results = res;
      }
      if (deal && ["agreed"].includes(deal.status)) entry.worked = true;
      if (label) entry.label = label;
      if (run.createdAt > entry.lastAt) entry.lastAt = run.createdAt;
    }
  }

  const recordsByKey = new Map(records.map((r) => [r.key, r]));
  for (const e of entries) {
    const rec = recordsByKey.get(e.key);
    if (rec) {
      e.tags = rec.tags;
      e.blacklisted = rec.blacklisted;
      e.notes = rec.notes.length;
    }
  }
  return entries.sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

export async function findCreator(workspaceId: string, key: string) {
  return (await buildRoster(workspaceId)).find((e) => e.key === key) ?? null;
}

export async function listCreatorRecords(workspaceId: string) {
  return (await kvList<CreatorRecord>("creatorNotes")).filter((r) => r.workspaceId === workspaceId);
}

export const getCreatorRecord = (workspaceId: string, key: string) => kvGet<CreatorRecord>("creatorNotes", recordId(workspaceId, key));

/** Changes the team's notes/tags/blacklist for a creator; keeps a snapshot of names and URLs for the blacklist. */
export async function updateCreatorRecord(
  workspaceId: string,
  entry: Pick<RosterEntry, "key" | "name" | "profiles" | "email">,
  patch: { note?: { by: string; text: string }; tags?: string[]; blacklisted?: boolean; blacklistReason?: string | null },
) {
  const now = new Date().toISOString();
  const prev = await getCreatorRecord(workspaceId, entry.key);
  const rec: CreatorRecord = {
    workspaceId,
    key: entry.key,
    name: entry.name,
    urls: entry.profiles.map((p) => norm(p.url)),
    email: entry.email,
    tags: patch.tags ? [...new Set(patch.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 20) : (prev?.tags ?? []),
    notes: patch.note ? [...(prev?.notes ?? []), { id: randomUUID().slice(0, 12), by: patch.note.by, at: now, text: patch.note.text.trim() }].slice(-200) : (prev?.notes ?? []),
    blacklisted: patch.blacklisted ?? prev?.blacklisted ?? false,
    blacklistReason: patch.blacklisted === false ? null : (patch.blacklistReason ?? prev?.blacklistReason ?? null),
    updatedAt: now,
  };
  await kvSet("creatorNotes", recordId(workspaceId, entry.key), rec);
  return rec;
}

/** The agency's blacklist, for the agent: names, profile URLs and emails it must skip. */
export async function blacklistFor(workspaceId: string | undefined) {
  if (!workspaceId) return [];
  return (await listCreatorRecords(workspaceId)).filter((r) => r.blacklisted).map((r) => ({ name: r.name, urls: r.urls, email: r.email }));
}

export const normalizeProfileUrl = norm;

/** Puts a creator from the database into a campaign's plan (as a new proposal). */
export function copyIntoCampaign(run: Run, entry: RosterEntry, source: Creator, campaignId: string): Creator {
  return {
    ...source,
    id: randomUUID().slice(0, 12),
    campaignId,
    round: run.round,
    archived: false,
    vote: null,
    reason: null,
    clientFeedback: null,
    profiles: entry.profiles,
  };
}
