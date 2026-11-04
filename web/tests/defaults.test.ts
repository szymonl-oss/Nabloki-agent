import { describe, expect, it } from "vitest";
import type { BrandProfile } from "@/lib/agent/schemas";
import { budgetFromBrief, defaultSettings, fitLimits } from "@/lib/outreach/policy";
import { openSlots, proposeSlots } from "@/lib/rewards";

const brand = (businessType: BrandProfile["businessType"]) => ({ name: "Firma", businessType, market: { country: "PL", language: "pl" } }) as BrandProfile;

describe("the budget the person wrote", () => {
  it("reads common ways of writing it", () => {
    expect(budgetFromBrief("mikrotwórcy, budżet 5000 zł.")).toEqual({ amount: 5000, currency: "PLN" });
    expect(budgetFromBrief("Mamy 5 tys. zł na kampanię")).toEqual({ amount: 5000, currency: "PLN" });
    expect(budgetFromBrief("Budżet: 12 000")).toEqual({ amount: 12000, currency: null });
    expect(budgetFromBrief("We have $2,500 for this")).toEqual({ amount: 2500, currency: "USD" });
    expect(budgetFromBrief("budget 3k EUR")).toEqual({ amount: 3000, currency: "EUR" });
  });

  it("ignores numbers that aren't money", () => {
    expect(budgetFromBrief("Kampania na 6 osób, 3 rolki do 20 listopada")).toBeNull();
    expect(budgetFromBrief("")).toBeNull();
  });
});

describe("settings that fit the business", () => {
  it("a shop: a parcel with a fee, never above an even share of the budget", () => {
    const s = defaultSettings({ brand: brand("physical_product"), currency: "PLN", locale: "pl", budget: { amount: 5000, currency: "PLN" }, creators: 5 });
    expect(s).toMatchObject({ reward: "product", offer: "mixed", goal: "sales" });
    expect(Math.max(...Object.values(s.rateLimits))).toBe(1000);
    expect(s.rateLimits.nano).toBeLessThanOrEqual(1000);
  });

  it("a restaurant: a visit, no fee; a creator asking for money goes to the person", () => {
    const s = defaultSettings({ brand: brand("local_service"), currency: "PLN", locale: "pl", budget: { amount: 5000, currency: "PLN" }, creators: 5 });
    expect(s).toMatchObject({ reward: "visit", offer: "gifting" });
    expect(Object.values(s.rateLimits)).toEqual([0, 0, 0, 0]);
  });

  it("without a budget the market limits stay; market data is capped the same way", () => {
    const s = defaultSettings({ brand: brand("physical_product"), currency: "PLN", locale: "pl" });
    expect(s.rateLimits.macro).toBeGreaterThan(10000);
    expect(fitLimits({ nano: 500, micro: 2500, mid: 8000, macro: 20000 }, { reward: "product", perCreator: 1234, currency: "PLN" })).toEqual({ nano: 500, micro: 1250, mid: 1250, macro: 1250 });
  });

  it("visit times: weekday evenings from three days on, one per creator and a spare", () => {
    const now = new Date(2026, 10, 4, 10, 0); // Wednesday
    const slots = proposeSlots(3, now);
    expect(slots).toHaveLength(4);
    expect(slots[0]).toBe("2026-11-10T18:00"); // the next Tuesday after Saturday the 7th
    expect(slots.every((x) => [2, 3, 4].includes(new Date(x).getDay()))).toBe(true);
    expect(openSlots({ slots }, now.getTime())).toHaveLength(4);
  });
});
