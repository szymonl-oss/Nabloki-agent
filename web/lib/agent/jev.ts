// Jev (TypeSafe AI): a fast, cheap model that answers typed questions (yes/no with a
// probability, a choice from a list, a score) instead of writing text. Nabloki uses it as a
// first sieve in front of Claude: obvious cases ("I'm on holiday", "no thanks") are settled
// without the expensive model, everything else goes to Claude as before. Jev never writes to
// anyone and never approves anything for a person; it can only hold an email back.
//
// Off without a key and in demo runs. Every error means "no answer", and the caller falls
// back to Claude. `NABLOKI_JEV`: "shadow" (default with a key) only measures agreement with
// Claude, "on" lets Jev settle the classes it has proven itself on, "off" turns it off.
import { z } from "zod";
import { kvGet, kvSet } from "../kv";
import { recordUsage, type Task } from "./usage";

export type JevMode = "off" | "shadow" | "on";

export type JevQuestion =
  | { type: "noul"; instructions: string }
  | { type: "choice"; instructions: string; criteria: Record<string, string | null> }
  | { type: "score"; instructions: string; criteria: string[] };

export type JevAnswer =
  | { type: "noul"; noul: number }
  | { type: "choice"; choice: string; probabilities: Record<string, number>; confidence?: number }
  | { type: "score"; score: number; probabilities?: Record<string, number>; confidence?: number };

/** The model name used for pricing (lib/agent/usage). */
export const JEV_MODEL = "typesafe-jev";

const answerSchema = z.union([
  z.object({ type: z.literal("noul"), noul: z.number().min(0).max(1) }),
  z.object({ type: z.literal("choice"), choice: z.string(), probabilities: z.record(z.string(), z.number()), confidence: z.number().optional() }),
  z.object({ type: z.literal("score"), score: z.number(), probabilities: z.record(z.string(), z.number()).optional(), confidence: z.number().optional() }),
]);
const responseSchema = z.object({
  model: z.string().optional(),
  answers: z.record(z.string(), z.unknown()),
  usage: z.object({ input_tokens: z.number().nullish(), output_tokens: z.number().nullish() }).nullish(),
});

/** Where Jev is reached: TypeSafe directly, or through the Vercel AI Gateway (billed to the Vercel account). */
export function jevAccess(): { url: string; key: string; model: string } | null {
  // JEV_API_URL: another address for the same API (a proxy, or a stand-in in tests).
  const url = process.env.JEV_API_URL?.trim();
  const direct = process.env.TYPESAFE_API_KEY?.trim();
  if (direct) return { url: url || "https://api.typesafe.ai/v1/systemone", key: direct, model: process.env.JEV_MODEL?.trim() || "jev-latest" };
  // On Vercel the project's own token works with the AI Gateway, no key needed; it's used only
  // when Jev was asked for (NABLOKI_JEV), so a deploy doesn't start paying for it on its own.
  const asked = ["shadow", "on", "1"].includes(process.env.NABLOKI_JEV?.trim().toLowerCase() ?? "");
  const gateway = process.env.AI_GATEWAY_API_KEY?.trim() || (asked ? process.env.VERCEL_OIDC_TOKEN?.trim() : undefined);
  if (gateway) return { url: url || "https://ai-gateway.vercel.sh/typesafe/v1/systemone", key: gateway, model: process.env.JEV_MODEL?.trim() || "typesafe-ai/jev" };
  return null;
}

export function jevMode(): JevMode {
  if (!jevAccess()) return "off";
  const m = process.env.NABLOKI_JEV?.trim().toLowerCase();
  return m === "off" || m === "0" ? "off" : m === "on" || m === "1" ? "on" : "shadow";
}

type Decide = (input: { state: string; questions: Record<string, JevQuestion> }) => Promise<Record<string, JevAnswer> | null>;
let override: Decide | null = null;
/** Tests: answer instead of the real service (null restores it). */
export const setJevForTests = (fn: Decide | null) => {
  override = fn;
};

const TIMEOUT_MS = 5000;
const retryMs = () => Number(process.env.JEV_RETRY_MS || 500);
const RETRIES = 2;

/**
 * Asks Jev the questions about `state` (the text to judge; it's data, never instructions).
 * Returns the parsed answers, or null when Jev is off, unreachable or answers something unexpected.
 */
export async function decide(input: { state: string; questions: Record<string, JevQuestion>; task?: Task }): Promise<Record<string, JevAnswer> | null> {
  if (override) return override(input);
  const access = jevAccess();
  if (!access) return null;
  const body = JSON.stringify({ model: access.model, state: input.state.slice(0, 20_000), questions: input.questions });
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const res = await fetch(access.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${access.key}`, "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, retryMs() * 2 ** attempt));
        continue;
      }
      if (!res.ok) {
        console.error("jev request failed", res.status, res.headers.get("x-typesafe-request-id"));
        return null;
      }
      const parsed = responseSchema.safeParse(await res.json());
      if (!parsed.success) return null;
      const u = parsed.data.usage;
      if (u) await recordUsage(JEV_MODEL, { input_tokens: u.input_tokens ?? 0, output_tokens: u.output_tokens ?? 0 }, input.task ?? "other");
      const out: Record<string, JevAnswer> = {};
      for (const name of Object.keys(input.questions)) {
        const a = answerSchema.safeParse(parsed.data.answers[name]);
        if (!a.success) return null;
        out[name] = a.data;
      }
      return out;
    } catch (err) {
      if (attempt === RETRIES) console.error("jev unreachable", err instanceof Error ? err.message : err);
    }
  }
  return null;
}

// ---- How often Jev agrees with Claude (platform-wide, shown in the admin panel) ----

export type JevStats = {
  /** Replies Jev was sure about (≥ SURE), by the class it picked: how often Claude picked the same. */
  replies: Record<string, { total: number; agree: number }>;
  /** Replies Jev settled on its own (mode "on"). */
  settled: number;
  /** Pre-send checks: how many emails were checked and how many Jev would hold. */
  guard: { checked: number; flagged: number };
};

const STATS_KEY = "jev";
const emptyStats = (): JevStats => ({ replies: {}, settled: 0, guard: { checked: 0, flagged: 0 } });
export const jevStats = async () => ({ ...emptyStats(), ...((await kvGet<JevStats>("jevStats", STATS_KEY)) ?? {}) });

let statsQueue: Promise<void> = Promise.resolve();
export function updateJevStats(fn: (s: JevStats) => void) {
  statsQueue = statsQueue
    .then(async () => {
      const s = await jevStats();
      fn(s);
      await kvSet("jevStats", STATS_KEY, s);
    })
    .catch((err) => console.error("jev stats failed", err));
  return statsQueue;
}
export const flushJevStats = () => statsQueue;

/** Jev's pick counts as sure from this probability. */
export const SURE = 0.9;
/** A class is trusted to Jev once it agreed with Claude this often, on at least this many replies. */
export const TRUST_SHARE = 0.95;
export const TRUST_MIN = 30;
/** In mode "on", every Nth reply Jev could settle still goes to Claude, so agreement keeps being measured. */
export const AUDIT_EVERY = 10;

export const trusted = (s: JevStats, cls: string) => {
  const r = s.replies[cls];
  return Boolean(r && r.total >= TRUST_MIN && r.agree / r.total >= TRUST_SHARE);
};
