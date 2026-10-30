// Dates that matter across all collaborations of an agency: drafts due, planned and
// actual publications, shipping, contracts and results checkpoints.
import type { Run } from "../agent/schemas";
import { CHECKPOINT_DAYS } from "../results/policy";
import { listRunsByWorkspace } from "../store";
import { listClients } from "../workspace";

export type CalendarKind = "draft_due" | "publish_due" | "posting" | "published" | "shipped" | "contract_sent" | "checkpoint";

export type CalendarEvent = {
  id: string;
  /** ISO date-time; for all-day events, midnight UTC of that day. */
  date: string;
  allDay: boolean;
  kind: CalendarKind;
  creatorName: string;
  clientId: string | null;
  clientName: string | null;
  campaignName: string;
  runId: string;
  dealId: string;
  assignee: string | null;
  done: boolean;
  /** Not done and in the past. */
  overdue: boolean;
  /** For checkpoints: days after publication. */
  day?: number;
};

const DAY = 24 * 60 * 60 * 1000;

export function eventsOf(run: Run, clientName: string | null, now = Date.now()): CalendarEvent[] {
  const out: CalendarEvent[] = [];
  const o = run.outreach;
  if (!o) return out;
  for (const d of o.deals) {
    const p = d.production;
    if (!p) continue;
    const base = {
      creatorName: d.creatorName,
      clientId: run.clientId ?? null,
      clientName,
      campaignName: run.campaigns.find((c) => c.id === d.campaignId)?.name ?? "",
      runId: run.id,
      dealId: d.id,
      assignee: d.assignee ?? null,
    };
    const add = (kind: CalendarKind, date: string | null | undefined, done: boolean, extra: Partial<CalendarEvent> = {}) => {
      if (!date || Number.isNaN(Date.parse(date))) return;
      const allDay = /^\d{4}-\d{2}-\d{2}$/.test(date);
      const iso = allDay ? `${date}T00:00:00.000Z` : new Date(date).toISOString();
      const end = allDay ? Date.parse(iso) + DAY : Date.parse(iso);
      out.push({ id: `${d.id}:${kind}${extra.day ? `:${extra.day}` : ""}`, date: iso, allDay, kind, done, overdue: !done && end < now, ...base, ...extra });
    };
    const published = p.stage === "published";
    add("draft_due", p.draftDueAt, p.stage === "approved" || published);
    add("publish_due", p.publishDueAt, published);
    if (!published) add("posting", p.postingDate, false);
    const publishedAt = p.results?.publishedAt ?? o.events.find((e) => e.kind === "published" && e.dealId === d.id)?.at;
    if (published) add("published", publishedAt, true);
    add("shipped", o.events.find((e) => e.kind === "shipped" && e.dealId === d.id)?.at, true);
    add("contract_sent", o.events.find((e) => e.kind === "contract_sent" && e.dealId === d.id)?.at, true);
    if (publishedAt) {
      for (const day of CHECKPOINT_DAYS) {
        add("checkpoint", new Date(Date.parse(publishedAt) + day * DAY).toISOString(), Boolean(p.results?.checkpointsDone.includes(day)), { day });
      }
    }
  }
  return out;
}

export async function listCalendar(workspaceId: string, now = Date.now()) {
  const [runs, clients] = await Promise.all([listRunsByWorkspace(workspaceId), listClients(workspaceId)]);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  return runs.flatMap((r) => eventsOf(r, (r.clientId && names.get(r.clientId)) || null, now)).sort((a, b) => a.date.localeCompare(b.date));
}
