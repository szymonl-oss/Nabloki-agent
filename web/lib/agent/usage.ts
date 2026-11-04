// What the AI costs, per company and per month: every model call is counted (tokens, web
// searches) and priced, so the admin sees the cost of each pilot and a company can have a
// monthly limit. Work that's already under way (conversations with creators) never stops
// at the limit; new research (a new campaign, more creators) waits for a person.
import { AsyncLocalStorage } from "node:async_hooks";
import { kvGet, kvSet } from "../kv";

/** What a call was for: picks the model (lib/agent/llm) and shows where the money goes. */
export type Task =
  | "video"
  | "brand"
  | "campaigns"
  | "creators"
  | "contact"
  | "outreach"
  | "production"
  | "chat"
  | "report"
  | "translate"
  | "read_invoice"
  | "read_rate_card"
  | "comments"
  | "style_note"
  | "other";

/** $ per million tokens (input, output, cache read, cache write 5 min) and per web search. */
const PRICES: Record<string, { input: number; output: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // Claude through kie.ai (lib/agent/providers): about 40% of Anthropic's price (kie.ai/pricing).
  // kie.ai lists no cache prices, so cached input is counted as plain input.
  "kie:claude-opus-5-5": { input: 1.6, output: 8, cacheRead: 1.6, cacheWrite: 1.6 },
  "kie:claude-sonnet-5-5": { input: 0.8, output: 4, cacheRead: 0.8, cacheWrite: 0.8 },
  "kie:claude-haiku-5-5": { input: 0.06, output: 0.3, cacheRead: 0.06, cacheWrite: 0.06 },
  // Jev (TypeSafe AI, lib/agent/jev): input only, output is free.
  "typesafe-jev": { input: 0.042, output: 0, cacheRead: 0, cacheWrite: 0 },
};
const WEB_SEARCH_USD = 10 / 1000;

export type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
};

export function costOf(model: string, u: Usage) {
  const p = PRICES[model] ?? PRICES[model.startsWith("kie:") ? "kie:claude-opus-5-5" : "claude-opus-5-5"];
  const m = (n: number | null | undefined, price: number) => ((n ?? 0) / 1e6) * price;
  return m(u.input_tokens, p.input) + m(u.output_tokens, p.output) + m(u.cache_read_input_tokens, p.cacheRead) + m(u.cache_creation_input_tokens, p.cacheWrite) + (u.server_tool_use?.web_search_requests ?? 0) * WEB_SEARCH_USD;
}

export type MonthUsage = {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  webSearches: number;
  costUsd: number;
  byTask: Partial<Record<Task, number>>;
  byModel: Record<string, number>;
};

const scope = new AsyncLocalStorage<{ workspaceId: string | null; language?: string | null }>();

/** Everything the AI does inside `fn` is counted for this company. */
export const withUsageScope = <T>(workspaceId: string | null | undefined, fn: () => Promise<T>, language?: string | null) => scope.run({ workspaceId: workspaceId ?? null, language: language ?? null }, fn);

/** The person's interface language for what the AI writes in this piece of work (e.g. "de"), if set. */
export const writingLanguage = () => scope.getStore()?.language ?? null;

export const monthKey = (d = new Date()) => d.toISOString().slice(0, 7);
const key = (workspaceId: string | null, month: string) => `${workspaceId ?? "none"}:${month}`;
const empty = (): MonthUsage => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, webSearches: 0, costUsd: 0, byTask: {}, byModel: {} });

// Counted in memory and written in one go, so many quick calls don't race on the store.
let queue: Promise<void> = Promise.resolve();

/** Records one model call; never throws (counting must not break the work). */
export function recordUsage(model: string, usage: Usage | null | undefined, task: Task = "other") {
  if (!usage) return Promise.resolve();
  const workspaceId = scope.getStore()?.workspaceId ?? null;
  const month = monthKey();
  const cost = costOf(model, usage);
  queue = queue
    .then(async () => {
      const cur = (await kvGet<MonthUsage>("aiUsage", key(workspaceId, month))) ?? empty();
      cur.calls += 1;
      cur.inputTokens += usage.input_tokens ?? 0;
      cur.outputTokens += usage.output_tokens ?? 0;
      cur.cacheReadTokens += usage.cache_read_input_tokens ?? 0;
      cur.webSearches += usage.server_tool_use?.web_search_requests ?? 0;
      cur.costUsd += cost;
      cur.byTask[task] = (cur.byTask[task] ?? 0) + cost;
      cur.byModel[model] = (cur.byModel[model] ?? 0) + cost;
      await kvSet("aiUsage", key(workspaceId, month), cur);
    })
    .catch((err) => console.error("usage record failed", err));
  return queue;
}

/** Waits until every counted call is written (tests, the end of a request). */
export const flushUsage = () => queue;

export const usageFor = async (workspaceId: string | null, month = monthKey()) => (await kvGet<MonthUsage>("aiUsage", key(workspaceId, month))) ?? empty();

/** The company's monthly limit in $ (its own, else the platform default; 0 = none). */
export const budgetFor = (ws: { aiBudgetUsd?: number | null } | null | undefined) => ws?.aiBudgetUsd ?? Number(process.env.NABLOKI_AI_BUDGET_USD || 0);

/** How much of the monthly limit is used: for the warning on "Today" and the stop on new research. */
export async function budgetState(ws: { id: string; aiBudgetUsd?: number | null } | null | undefined) {
  if (!ws) return { limit: 0, used: 0, share: 0, over: false, warn: false };
  const limit = budgetFor(ws);
  const used = (await usageFor(ws.id)).costUsd;
  const share = limit > 0 ? used / limit : 0;
  return { limit, used, share, over: limit > 0 && used >= limit, warn: limit > 0 && share >= 0.8 };
}
