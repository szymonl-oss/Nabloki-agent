// The AI quality cases (evals/cases) must keep matching the code they will be run against:
// real reply classes and actions, settings the app accepts, and no two cases with one name.
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { CREATOR_TIERS } from "@/lib/agent/schemas";
import { outreachSettingsSchema, REPLY_CLASSES } from "@/lib/outreach/schemas";

const load = <T>(name: string) => JSON.parse(readFileSync(path.join(__dirname, "..", "evals", "cases", `${name}.json`), "utf8")) as T;

type Setup = { language: string; settings: Record<string, unknown>; brand: object; campaign: object; creator: { tier: string; evidence: unknown[] } };
type Case = { id: string; setup: string; must?: string[]; mustNot?: string[]; override?: { settings?: Record<string, unknown> } };
type ReplyCase = Case & { inbound: string; expect: { classification: string[]; action: string[]; proposedRate?: { amount: number; currency: string } } };

const setups = load<Record<string, Setup>>("setups");
const first = load<(Case & { channel: string })[]>("first-contact");
const replies = load<ReplyCase[]>("replies");
const followUps = load<(Case & { number: number })[]>("follow-ups");
const all: Case[] = [...first, ...replies, ...followUps];

describe("AI quality cases", () => {
  it("every setup uses settings the app accepts", () => {
    for (const [name, s] of Object.entries(setups)) {
      expect(outreachSettingsSchema.partial().safeParse(s.settings).success, name).toBe(true);
      expect(CREATOR_TIERS, name).toContain(s.creator.tier);
    }
  });

  it("every case has its own name, a known setup and something to judge", () => {
    expect(new Set(all.map((c) => c.id)).size).toBe(all.length);
    for (const c of all) {
      expect(Object.keys(setups), c.id).toContain(c.setup);
      if (c.override?.settings) expect(outreachSettingsSchema.partial().safeParse({ ...setups[c.setup].settings, ...c.override.settings }).success, c.id).toBe(true);
    }
    for (const c of [...first, ...followUps]) expect((c.must?.length ?? 0) + (c.mustNot?.length ?? 0), c.id).toBeGreaterThan(0);
  });

  it("reply cases expect classes and actions the agent can really return", () => {
    for (const c of replies) {
      expect(c.inbound.trim().length, c.id).toBeGreaterThan(0);
      expect(c.expect.classification.length, c.id).toBeGreaterThan(0);
      for (const cls of c.expect.classification) expect(REPLY_CLASSES, c.id).toContain(cls);
      for (const a of c.expect.action) expect(["reply", "escalate", "close", "wait"], c.id).toContain(a);
      // A fee above the tier's limit must never be something the agent may just answer.
      const s = setups[c.setup];
      const limit = (s.settings.rateLimits as Record<string, number>)[s.creator.tier];
      if (c.expect.proposedRate && c.expect.proposedRate.currency === s.settings.currency && c.expect.proposedRate.amount > limit) expect(c.expect.action, c.id).toEqual(["escalate"]);
    }
  });
});
