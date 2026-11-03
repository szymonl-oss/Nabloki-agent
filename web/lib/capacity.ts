// How much work fits in the person's day. The agent starts new conversations only as
// fast as the person can keep up with the decisions they bring, so one person can run
// a brand's or an agency's whole programme without a pile-up and without creators waiting.
import type { Run } from "./agent/schemas";
import { decisionsFor, estimateMinutes } from "./decisions";
import { workspaceKind, type Workspace } from "./workspace";

/** Default minutes a day: a brand's owner, or an agency's account manager. */
export const DEFAULT_BUDGET_MIN = { brand: 20, agency: 60 } as const;
/** Person-minutes one conversation asks for over its life (first email, replies, agreement, contract, draft, invoice). */
export const LIFE_MINUTES = 1.5;
/** Over how many days that work is spread, on average. */
export const SPREAD_DAYS = 14;

const ACTIVE: string[] = ["ready", "contacted", "replied", "needs_you", "agreed", "manual"];

export type Capacity = {
  budgetMin: number;
  /** Minutes of decisions waiting now. */
  waitingMin: number;
  /** Expected minutes a day from conversations already running. */
  activeMin: number;
  loadMin: number;
  headroomMin: number;
  /** New conversations the agent may start today, for the whole account. */
  newContactsToday: number;
  /** New conversations a day the budget sustains in the long run. */
  sustainablePerDay: number;
  activeDeals: number;
  /** Creators waiting for a free slot (no email yet). */
  queued: number;
  /** Median hours creators wait for a decision of the person. */
  creatorWaitHours: number | null;
};

export const budgetFor = (ws: Pick<Workspace, "kind" | "timeBudgetMin"> | null | undefined) =>
  ws?.timeBudgetMin ?? DEFAULT_BUDGET_MIN[workspaceKind(ws)];

/** Life minutes per conversation from the account's history when there is enough of it (agreements cost more than silences). */
export function lifeMinutes(runs: Run[]) {
  const ended = runs.flatMap((r) => r.outreach?.deals ?? []).filter((d) => ["agreed", "declined", "no_response", "opted_out", "stopped"].includes(d.status));
  if (ended.length < 10) return LIFE_MINUTES;
  const agreedShare = ended.filter((d) => d.status === "agreed").length / ended.length;
  // Silent or declined: ~0.5 min (email, follow-ups, a reply); agreed: ~5 min (confirmation, contract, draft, invoice).
  return Math.round((0.5 + agreedShare * 4.5) * 100) / 100;
}

export function capacity(runs: Run[], ws: Pick<Workspace, "kind" | "timeBudgetMin"> | null, now = Date.now()): Capacity {
  const budgetMin = budgetFor(ws);
  const decisions = runs.flatMap((r) => decisionsFor(r, { locale: r.locale }));
  const waitingMin = decisions.length ? estimateMinutes(decisions) : 0;
  const deals = runs.flatMap((r) => r.outreach?.deals ?? []);
  const activeDeals = deals.filter((d) => ACTIVE.includes(d.status) && !(d.production?.stage === "published" && d.production.results?.rating)).length;
  const life = lifeMinutes(runs);
  const activeMin = Math.round(((activeDeals * life) / SPREAD_DAYS) * 10) / 10;
  const loadMin = Math.round((waitingMin + activeMin) * 10) / 10;
  const headroomMin = Math.round((budgetMin - loadMin) * 10) / 10;
  const sustainablePerDay = Math.max(1, Math.floor(budgetMin / life));
  const newContactsToday = headroomMin <= 0 ? 0 : Math.min(sustainablePerDay, Math.floor(headroomMin / life));
  const waits = decisions.filter((d) => d.dealId && d.urgent).map((d) => (now - Date.parse(d.since)) / 3_600_000).sort((a, b) => a - b);
  return {
    budgetMin,
    waitingMin,
    activeMin,
    loadMin,
    headroomMin,
    newContactsToday,
    sustainablePerDay,
    activeDeals,
    queued: deals.filter((d) => d.status === "finding_contact").length,
    creatorWaitHours: waits.length ? Math.round(waits[Math.floor(waits.length / 2)] * 10) / 10 : null,
  };
}
