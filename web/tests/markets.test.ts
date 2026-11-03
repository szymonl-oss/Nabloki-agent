import { describe, expect, it } from "vitest";
import { localTime } from "@/lib/decisions/digest";
import { convert, disclosureFor, marketOf, roundMoney } from "@/lib/markets";
import { checkOutbound, moneyIn } from "@/lib/outreach/guard";
import { defaultSettings, isOptOut, legalFooter } from "@/lib/outreach/policy";
import { defaultProductionSettings } from "@/lib/production/policy";
import type { Deal } from "@/lib/outreach/schemas";

const brand = (country: string, language: string) => ({ name: "Lumi", market: { country, language }, products: ["krem"], socials: [] }) as never;

describe("every market", () => {
  it("knows currency, email law and ad disclosure per country, with defaults for the rest", () => {
    expect(marketOf("US")).toMatchObject({ currency: "USD", law: "can_spam", feeFactor: 1 });
    expect(marketOf("DE")).toMatchObject({ currency: "EUR", law: "gdpr" });
    expect(marketOf("GB")).toMatchObject({ currency: "GBP", law: "uk_gdpr" });
    expect(marketOf("CA").law).toBe("casl");
    expect(marketOf("BR")).toMatchObject({ currency: "BRL", law: "lgpd" });
    expect(marketOf("JP").currency).toBe("JPY");
    expect(marketOf("XX")).toMatchObject({ currency: "USD", law: "generic", feeFactor: 0.5 });
    expect(disclosureFor("de")).toContain("#anzeige");
    expect(disclosureFor("ja")).toContain("#PR");
    expect(disclosureFor("sw")).toEqual(["#ad", "#sponsored"]);
    expect(convert(100, "USD", "EUR")).toBeCloseTo(92.6, 0);
    expect(roundMoney(123_456, "JPY")).toBe(123_000);
  });

  it("default limits and disclosure follow the brand's market", () => {
    const pl = defaultSettings({ brand: brand("PL", "pl"), currency: "PLN", locale: "pl" }).rateLimits;
    expect(pl).toEqual({ nano: 600, micro: 3000, mid: 8000, macro: 25000 });
    const us = defaultSettings({ brand: brand("US", "en"), currency: "USD", locale: "en" }).rateLimits;
    expect(us.micro).toBeGreaterThan(pl.micro / 4); // higher than Polish fees in dollars
    const jp = defaultSettings({ brand: brand("JP", "ja"), currency: "JPY", locale: "en" }).rateLimits;
    expect(jp.micro % 1000).toBe(0);
    expect(defaultProductionSettings({ brand: brand("DE", "de"), locale: "en" }).disclosureTags).toEqual(["#anzeige", "#werbung"]);
    expect(defaultProductionSettings({ brand: brand("US", "en"), locale: "pl" }).disclosureTags).toEqual(["#ad", "#sponsored"]);
  });

  it("reads money in any currency, and a bare $ as the campaign's dollars", () => {
    expect(moneyIn("Mein Honorar: 1.200 EUR, oder CHF 900").map((m) => [m.amount, m.currency])).toEqual([[1200, "EUR"], [900, "CHF"]]);
    expect(moneyIn("R$ 900 por post, ¥50,000 no Japão").map((m) => m.currency)).toEqual(["BRL", "JPY"]);
    expect(moneyIn("$500 per reel", "CAD")[0].currency).toBe("CAD");
    expect(moneyIn("let's try 2 try again")).toEqual([]);
    expect(moneyIn("budget 3000 TRY")[0]).toMatchObject({ amount: 3000, currency: "TRY" });
  });

  it("legal footer in the creator's language; US and Canada also need the sender's postal address", () => {
    expect(legalFooter("de", "https://ola.de/kontakt")).toContain("„STOP“");
    expect(legalFooter("fr", null)).toContain("« STOP »");
    expect(legalFooter("en", null, { law: "can_spam", address: "Lumi, 1 Main St, NY" })).toContain("1 Main St");
    expect(legalFooter("en", null, { law: "gdpr", address: "Lumi, 1 Main St, NY" })).not.toContain("Main St");
    expect(isOptOut("Bitte abmelden")).toBe(true);
    expect(isOptOut("Por favor, dar de baja")).toBe(true);

    const deal = { id: "d", creatorId: "c", tier: "micro", email: "a@b.com", emailSource: null, agreedRate: null } as unknown as Deal;
    const settings = { ...defaultSettings({ brand: brand("US", "en"), currency: "USD", locale: "en" }), offerNotes: "" };
    const ctx = { run: { input: { url: "https://lumi.com", brief: "" }, brand: brand("US", "en"), creators: [{ id: "c", name: "Amy", country: "US", profiles: [], evidence: [] }], locale: "en" } as never, deal, settings };
    expect(checkOutbound({ body: "Hi Amy, we love your work!", kind: "first" }, ctx).map((f) => f.kind)).toEqual(["address"]);
    expect(checkOutbound({ body: "Hi Amy, we love your work!", kind: "first" }, { ...ctx, settings: { ...settings, senderAddress: "Lumi, 1 Main St, NY" } })).toEqual([]);
  });

  it("the morning review follows the account's time zone", () => {
    const at = new Date("2026-11-03T12:30:00Z");
    expect(localTime(at, "America/New_York")).toEqual({ hour: 7, date: "2026-11-03" });
    expect(localTime(at, "Asia/Tokyo")).toEqual({ hour: 21, date: "2026-11-03" });
    expect(localTime(at, "Not/AZone")).toEqual({ hour: 12, date: "2026-11-03" });
  });
});
