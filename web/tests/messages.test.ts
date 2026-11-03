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
