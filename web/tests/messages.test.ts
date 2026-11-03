import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const load = (lang: string) => JSON.parse(readFileSync(path.join(__dirname, "..", "messages", `${lang}.json`), "utf8")) as Record<string, unknown>;
const keys = (o: unknown, prefix = ""): string[] =>
  o && typeof o === "object" ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => (v && typeof v === "object" ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`])) : [];

describe("interface texts", () => {
  it("every language has the same keys as Polish", () => {
    const base = new Set(keys(load("pl")));
    for (const lang of ["en"]) {
      const other = new Set(keys(load(lang)));
      expect([...base].filter((k) => !other.has(k)), `${lang} is missing`).toEqual([]);
      expect([...other].filter((k) => !base.has(k)), `${lang} has extra`).toEqual([]);
    }
  });

  it("the other languages translate what outsiders see in full, and never break a placeholder", () => {
    // Creators (hub), clients (share page, report) and visitors (landing page) get their language in full;
    // the rest of the app falls back to English until it's translated.
    const FULL = ["meta", "nav", "hero", "integrations", "vs", "how", "features", "email", "pricing", "faq", "cta", "footer", "portal", "share", "report"];
    const en = load("en");
    const enKeys = new Set(keys(en));
    const placeholders = (s: string) => [...s.matchAll(/\{(\w+)/g)].map((m) => m[1]).sort().join(",");
    const get = (o: unknown, key: string) => key.split(".").reduce<unknown>((x, k) => (x as Record<string, unknown>)?.[k], o);
    for (const lang of ["de", "es", "fr", "it", "pt", "nl"]) {
      const msgs = load(lang);
      const own = keys(msgs);
      expect(own.filter((k) => !enKeys.has(k)), `${lang} has keys English doesn't`).toEqual([]);
      for (const ns of FULL) expect(keys(en[ns], `${ns}.`).filter((k) => !own.includes(k)), `${lang} misses in ${ns}`).toEqual([]);
      for (const k of own) {
        const a = get(en, k);
        const b = get(msgs, k);
        if (typeof a === "string") expect(placeholders(String(b)), `${lang}: ${k}`).toBe(placeholders(a));
      }
    }
  });

  it("every agent log event has a label", () => {
    const src = readFileSync(path.join(__dirname, "..", "lib", "outreach", "schemas.ts"), "utf8");
    const block = src.slice(src.indexOf("export type OutreachEvent = {"), src.indexOf("dealId?: string;", src.indexOf("export type OutreachEvent = {")));
    const kinds = [...block.matchAll(/\| "(\w+)"/g)].map((m) => m[1]).filter((k) => k !== "person_action");
    for (const lang of ["pl", "en"]) {
      const events = ((load(lang).outreach as Record<string, Record<string, Record<string, Record<string, string>>>>).board.log.events);
      expect(kinds.filter((k) => !events[k]), lang).toEqual([]);
    }
  });
});
