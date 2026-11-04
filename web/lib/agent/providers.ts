// Where Claude is reached. kie.ai (KIE_API_KEY) resells Claude for about 40% of Anthropic's
// price through an Anthropic-compatible address; Anthropic (ANTHROPIC_API_KEY) is the original.
// With both keys, kie.ai goes first and Anthropic is the spare:
// - kie.ai refuses a request because of a feature (web search, structured output, images...):
//   the same request goes to Anthropic and, once Anthropic has done it, requests that need that
//   feature go straight to Anthropic for a day (remembered in kv, shown in the owner's panel);
// - kie.ai is down or slow: that one request goes to Anthropic, the next one tries kie.ai again.
// With one key, that provider does everything; with none, the app runs the demo.
import Anthropic from "@anthropic-ai/sdk";
import { kvGet, kvSet } from "../kv";

export type Provider = "kie" | "anthropic";
/** What a request needs from the provider. */
export type Need = "web" | "tools" | "format" | "images" | "documents";

const KIE_BASE = () => process.env.KIE_BASE_URL?.trim() || "https://api.kie.ai/anthropic";
const DAY = 86_400_000;

export const kieKey = () => process.env.KIE_API_KEY?.trim() || null;
export const anthropicKey = () => process.env.ANTHROPIC_API_KEY?.trim() || null;

/** The providers with a key, in the order they're tried. */
export const configuredProviders = (): Provider[] => [...(kieKey() ? (["kie"] as const) : []), ...(anthropicKey() ? (["anthropic"] as const) : [])];
export const aiConfigured = () => configuredProviders().length > 0;

const clients = new Map<string, Anthropic>();
function clientFor(p: Provider) {
  // Rebuilt when the key changes (tests, a redeploy with a new key).
  const key = p === "kie" ? `kie:${kieKey()}:${KIE_BASE()}` : `anthropic:${anthropicKey()}:${process.env.ANTHROPIC_BASE_URL ?? ""}`;
  let c = clients.get(key);
  if (!c) {
    // The SDK sends the key as "Authorization: Bearer <key>", which is what kie.ai reads.
    c = p === "kie" ? new Anthropic({ apiKey: kieKey(), baseURL: KIE_BASE(), maxRetries: 1 }) : new Anthropic();
    clients.set(key, c);
  }
  return c;
}

let override: Anthropic | null = null;
/** Tests: one client for every request (null restores the providers). */
export const setClientOverride = (c: Anthropic | null) => {
  override = c;
};

// ---- What kie.ai can't do (learned from refusals) ----

export type KieGaps = Partial<Record<Need, { at: number; reason: string }>>;
let cache: { at: number; gaps: KieGaps } | null = null;

export async function kieGaps(now = Date.now()): Promise<KieGaps> {
  if (!cache || now - cache.at > 60_000) cache = { at: now, gaps: (await kvGet<KieGaps>("aiProvider", "kieGaps")) ?? {} };
  return Object.fromEntries(Object.entries(cache.gaps).filter(([, g]) => g && now - g.at < DAY)) as KieGaps;
}

async function rememberGap(needs: Need[], reason: string) {
  const gaps = await kieGaps();
  // The feature that's most likely the cause: the rarest one this request needed.
  const blame = (["web", "images", "documents", "format", "tools"] as Need[]).find((n) => needs.includes(n));
  if (!blame) return;
  gaps[blame] = { at: Date.now(), reason: reason.slice(0, 300) };
  cache = { at: Date.now(), gaps };
  await kvSet("aiProvider", "kieGaps", gaps);
}

export const forgetKieGapsForTests = () => {
  cache = null;
};

const status = (err: unknown) => (err instanceof Anthropic.APIError ? err.status : undefined);
/** kie.ai turned the request down for what it asked (not for being down). */
const refusedFeature = (err: unknown) => [400, 404, 405, 415, 422].includes(status(err) ?? 0);
/** kie.ai couldn't answer at all: down, overloaded, a bad key, the network. */
const unavailable = (err: unknown) => {
  const s = status(err);
  return s === undefined ? err instanceof Anthropic.AnthropicError : s === 401 || s === 403 || s === 408 || s === 429 || s >= 500;
};

/**
 * Runs one model request on the best provider, falling back to Anthropic when kie.ai can't do it.
 * `fn` gets the client and the provider (prices and some parameters differ). Errors from the last
 * provider tried are thrown as they are, so callers report them as before.
 */
export async function withProvider<T>(needs: Need[], fn: (client: Anthropic, provider: Provider) => Promise<T>): Promise<T> {
  if (override) return fn(override, "anthropic");
  let order = configuredProviders();
  if (order.includes("kie") && order.includes("anthropic")) {
    const gaps = await kieGaps();
    if (needs.some((n) => gaps[n])) order = ["anthropic"];
  }
  // No key at all: the SDK's own error, as before.
  if (!order.length) return fn(new Anthropic(), "anthropic");

  for (let i = 0; i < order.length; i++) {
    const p = order[i];
    try {
      return await fn(clientFor(p), p);
    } catch (err) {
      const last = i === order.length - 1;
      if (p !== "kie" || last || !(refusedFeature(err) || unavailable(err))) throw err;
      const result = await fn(clientFor("anthropic"), "anthropic");
      // Anthropic did what kie.ai refused: next time this kind of request goes there directly.
      if (refusedFeature(err)) await rememberGap(needs, err instanceof Error ? err.message : String(err)).catch(() => {});
      return result;
    }
  }
  throw new Error("unreachable");
}

/** The model name usage is priced under (lib/agent/usage). */
export const pricedModel = (provider: Provider, model: string) => (provider === "kie" ? `kie:${model}` : model);
