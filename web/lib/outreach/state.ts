// Small helpers shared by the negotiator and the producer loops.
import { randomUUID } from "node:crypto";
import type { Run } from "../agent/schemas";
import { updateRun } from "../store";
import { DAY_MS } from "./policy";
import type { Deal, Message, Outreach, OutreachEvent } from "./schemas";

const MAX_EVENTS = 300;
const HOUR_MS = 60 * 60 * 1000;

export const shortId = () => randomUUID().replace(/-/g, "").slice(0, 12);
export const now = () => new Date();

// Demo mode compresses time so the whole loop is visible in a couple of minutes.
export function timeScale(run: Pick<Run, "demo">) {
  if (!run.demo) return { day: DAY_MS, hour: HOUR_MS };
  return {
    day: Number(process.env.NABLOKI_DEMO_DAY_MS || 20_000),
    hour: Number(process.env.NABLOKI_DEMO_HOUR_MS || 8_000),
  };
}

export function pushEvent(o: Outreach, event: Omit<OutreachEvent, "at">) {
  o.events.push({ ...event, at: now().toISOString() });
  if (o.events.length > MAX_EVENTS) o.events.splice(0, o.events.length - MAX_EVENTS);
}

export function newMessage(
  partial: Pick<Message, "direction" | "kind" | "subject" | "body" | "status" | "sendAt"> & Partial<Message>,
): Message {
  return { id: shortId(), createdAt: now().toISOString(), sentAt: null, messageId: null, error: null, ...partial };
}

export const withDeal = (runId: string, dealId: string, fn: (deal: Deal, o: Outreach, run: Run) => void) =>
  updateRun(runId, (run) => {
    const o = run.outreach;
    const deal = o?.deals.find((d) => d.id === dealId);
    if (o && deal) fn(deal, o, run);
  });

export function replySubject(deal: Deal) {
  const last = [...deal.messages].reverse().find((m) => m.subject && m.kind !== "dm");
  const s = last?.subject ?? "";
  return s.toLowerCase().startsWith("re:") ? s : `Re: ${s}`;
}
