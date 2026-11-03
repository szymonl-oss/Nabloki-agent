// When people hear about decisions: what blocks a creator (or waits too long) right away,
// everything else once a day in a morning review with an estimate of how long it takes.
// The agent never decides because nobody answered; it only reminds, once.
import type { Run } from "../agent/schemas";
import { kvGet, kvList, kvSet } from "../kv";
import { asAttention, notify, notifyDigest } from "../notify";
import { listRunsByWorkspace, updateRun } from "../store";
import type { Workspace } from "../workspace";
import { decisionsFor, type Decision, type DecisionKind } from "./index";

/** Rough seconds a person needs per decision, to say how long the review takes. */
const SECONDS: Record<DecisionKind, number> = {
  message: 25,
  agreement: 60,
  escalation: 90,
  contract: 120,
  content: 90,
  invoice: 30,
  shipping: 30,
  task: 60,
  replacement: 20,
  more_creators: 15,
  next_steps: 45,
  client_feedback: 60,
  questions: 120,
};

export function estimateMinutes(items: Decision[]) {
  // Items in a pack are skimmed together: a third of the time each.
  const secs = items.reduce((n, d) => n + (d.batch ? SECONDS[d.kind] / 3 : SECONDS[d.kind]), 0);
  return Math.max(1, Math.round(secs / 60));
}

const MORNING_HOUR = 7;
const warsaw = (now: Date) => ({
  hour: Number(new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Europe/Warsaw" }).format(now)),
  date: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Warsaw" }).format(now),
});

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
  if (items.length) await notify(run, items);
  await updateRun(run.id, (r) => {
    if (!r.outreach) return;
    r.outreach.notifiedKeys = [...new Set([...known, ...fresh.map((d) => d.key)])];
    r.outreach.remindedKeys = [...new Set([...reminded, ...late.map((d) => d.key)])];
  });
}

/** Once a day per account, from 7:00 Warsaw time: one review of everything not announced yet. */
export async function decisionDigests(now = new Date()) {
  const { hour, date } = warsaw(now);
  if (hour < MORNING_HOUR) return;
  for (const ws of await kvList<Workspace>("workspaces")) {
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
      ...pending.filter((d) => !d.batch || (packs.get(d.batch) ?? 0) < 2).map((d) => d.title),
    ];
    await notifyDigest(ws.id, locale, title, lines.slice(0, 40), pending.slice(0, 12).map((d) => asAttention(d)));
    for (const run of runs) {
      const keys = pending.filter((d) => d.runId === run.id).map((d) => d.key);
      if (keys.length && run.outreach) await updateRun(run.id, (r) => (r.outreach!.notifiedKeys = [...new Set([...(r.outreach!.notifiedKeys ?? []), ...keys])]));
    }
  }
}
