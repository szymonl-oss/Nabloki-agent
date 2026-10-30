// Once a day per agency: what's due today and tomorrow, and what's late.
import { kvGet, kvList, kvSet } from "../kv";
import { notifyWorkspace } from "../notify";
import { listRunsByWorkspace } from "../store";
import type { Workspace } from "../workspace";
import { listCalendar, type CalendarEvent } from "./index";

const DAY = 24 * 60 * 60 * 1000;
const LABELS: Record<CalendarEvent["kind"], [string, string]> = {
  draft_due: ["szkic", "draft due"],
  publish_due: ["publikacja", "publication due"],
  posting: ["planowana publikacja", "planned post"],
  published: ["opublikowano", "published"],
  shipped: ["wysłano produkt", "product shipped"],
  contract_sent: ["umowa wysłana", "contract sent"],
  checkpoint: ["wyniki", "results check"],
};

export function digestLines(events: CalendarEvent[], now: Date, locale: "pl" | "en") {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const i = locale === "pl" ? 0 : 1;
  const describe = (e: CalendarEvent) => `${LABELS[e.kind][i]}: ${e.creatorName} (${[e.clientName, e.campaignName].filter(Boolean).join(" · ")})`;
  const open = events.filter((e) => !e.done && e.kind !== "checkpoint");
  const late = open.filter((e) => e.overdue).map((e) => `${locale === "pl" ? "Po terminie" : "Late"}: ${describe(e)}`);
  const today = open.filter((e) => !e.overdue && Date.parse(e.date) < start + DAY).map((e) => `${locale === "pl" ? "Dziś" : "Today"}: ${describe(e)}`);
  const tomorrow = open.filter((e) => Date.parse(e.date) >= start + DAY && Date.parse(e.date) < start + 2 * DAY).map((e) => `${locale === "pl" ? "Jutro" : "Tomorrow"}: ${describe(e)}`);
  return [...late, ...today, ...tomorrow];
}

/** Called from the background tick; sends at most one digest per agency per day. */
export async function dailyDigests(now = new Date()) {
  const date = now.toISOString().slice(0, 10);
  for (const ws of await kvList<Workspace>("workspaces")) {
    const id = `${ws.id}:${date}`;
    if (await kvGet("digests", id)) continue;
    await kvSet("digests", id, { checkedAt: now.toISOString() });
    const locale = (await listRunsByWorkspace(ws.id))[0]?.locale ?? "pl";
    const lines = digestLines(await listCalendar(ws.id, now.getTime()), now, locale);
    if (!lines.length) continue;
    const title = locale === "pl" ? `Nabloki: kalendarz na dziś i jutro (${ws.name})` : `Nabloki: today and tomorrow (${ws.name})`;
    await notifyWorkspace(ws.id, locale, title, lines.slice(0, 30), "/app/calendar").catch((err) => console.error("daily digest failed", err));
  }
}
