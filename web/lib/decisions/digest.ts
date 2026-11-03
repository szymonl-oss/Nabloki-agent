// When people hear about decisions: what blocks a creator (or waits too long) right away,
// everything else once a day in a morning review with an estimate of how long it takes.
// The agent never decides because nobody answered; it only reminds, once.
import type { Run } from "../agent/schemas";
import { kvGet, kvList, kvSet } from "../kv";
import { asAttention, notify, notifyDigest } from "../notify";
import { listRunsByWorkspace, updateRun } from "../store";
import type { Workspace } from "../workspace";
import { decisionsFor, estimateMinutes } from "./index";

export { estimateMinutes };

const MORNING_HOUR = 7;
/** The hour and date in the account's own time zone (UTC when it isn't known yet). */
export const localTime = (now: Date, timeZone = "UTC") => {
  const tz = (() => {
    try {
      new Intl.DateTimeFormat("en", { timeZone });
      return timeZone;
    } catch {
      return "UTC";
    }
  })();
  return {
    hour: Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: tz }).format(now)),
    date: new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(now),
  };
};

/**
 * Called on every pass over a campaign: urgent decisions are announced at once; anything
 * waiting longer than a day gets one reminder. The rest waits for the morning review.
 */
export async function notifyUrgent(run: Run, dayMs: number, now = Date.now()) {
  const o = run.outreach;
  if (!o) return;
  const decisions = decisionsFor(run, { locale: run.locale });
  const present = new Set(decisions.map((d) => d.key));
  const known = new Set((o.notifiedKeys ?? []).filter((k) => present.has(k)));
  const reminded = new Set((o.remindedKeys ?? []).filter((k) => present.has(k)));
  const fresh = decisions.filter((d) => d.urgent && !known.has(d.key));
  const late = decisions.filter((d) => !reminded.has(d.key) && now - Date.parse(d.since) > dayMs && !fresh.includes(d));
  const pl = run.locale === "pl";
  const items = [...fresh.map((d) => asAttention(d)), ...late.map((d) => asAttention(d, pl ? "Przypomnienie, czeka ponad dobę: " : "Reminder, waiting over a day: "))];
  // The link opens the review queue at the first of these decisions.
  if (items.length) await notify(run, items, `/app/inbox?d=${encodeURIComponent(items[0].key)}`);
  await updateRun(run.id, (r) => {
    if (!r.outreach) return;
    r.outreach.notifiedKeys = [...new Set([...known, ...fresh.map((d) => d.key)])];
    r.outreach.remindedKeys = [...new Set([...reminded, ...late.map((d) => d.key)])];
  });
}

/** Once a day per account, from 7:00 in the account's time zone: one review of everything not announced yet. */
export async function decisionDigests(now = new Date()) {
  for (const ws of await kvList<Workspace>("workspaces")) {
    const { hour, date } = localTime(now, ws.timeZone);
    if (hour < MORNING_HOUR) continue;
    const id = `${ws.id}:${date}`;
    if (await kvGet("decisionDigests", id)) continue;
    await kvSet("decisionDigests", id, { at: now.toISOString() });
    const runs = await listRunsByWorkspace(ws.id);
    const locale = runs[0]?.locale ?? "pl";
    const pending = runs.flatMap((run) => {
      const known = new Set(run.outreach?.notifiedKeys ?? []);
      return decisionsFor(run, { locale }).filter((d) => !known.has(d.key));
    });
    if (!pending.length) continue;
    const pl = locale === "pl";
    const minutes = estimateMinutes(pending);
    const title = pl
      ? `Nabloki: poranny przegląd (${ws.name}): ${pending.length} ${pending.length === 1 ? "sprawa" : "spraw"}, ok. ${minutes} min`
      : `Nabloki: morning review (${ws.name}): ${pending.length} item${pending.length === 1 ? "" : "s"}, about ${minutes} min`;
    const packs = new Map<string, number>();
    for (const d of pending) if (d.batch) packs.set(d.batch, (packs.get(d.batch) ?? 0) + 1);
    const packNames: Record<string, [string, string]> = { start: ["Start rozmów", "Starting conversations"], routine: ["Wiadomości rutynowe", "Routine messages"], contracts: ["Umowy bez zmian warunków", "Agreements with unchanged terms"] };
    const lines = [
      ...[...packs].filter(([, n]) => n > 1).map(([b, n]) => (pl ? `Pakiet „${packNames[b][0]}”: ${n} do przejrzenia i zatwierdzenia jednym kliknięciem` : `Pack "${packNames[b][1]}": ${n} to review and approve with one click`)),
      ...pending.filter((d) => !d.batch || (packs.get(d.batch) ?? 0) < 2).map((d) => d.summary),
    ];
    await notifyDigest(ws.id, locale, title, lines.slice(0, 40), pending.slice(0, 12).map((d) => asAttention(d)));
    for (const run of runs) {
      const keys = pending.filter((d) => d.runId === run.id).map((d) => d.key);
      if (keys.length && run.outreach) await updateRun(run.id, (r) => (r.outreach!.notifiedKeys = [...new Set([...(r.outreach!.notifiedKeys ?? []), ...keys])]));
    }
  }
}
