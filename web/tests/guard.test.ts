import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { applyAction } from "@/lib/outreach/actions";
import { checkOutbound, moneyIn, type GuardContext } from "@/lib/outreach/guard";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import type { Deal } from "@/lib/outreach/schemas";
import { attentionItems } from "@/lib/notify";
import { getRun, updateRun } from "@/lib/store";

const brand = { name: "Lumi Skin", market: { country: "PL", language: "pl" }, socials: [{ platform: "instagram", url: "https://instagram.com/lumiskin" }] } as never;
const settings = { ...defaultSettings({ brand, currency: "PLN", locale: "pl" }), rateLimits: { nano: 500, micro: 3000, mid: 8000, macro: 20000 }, offer: "mixed" as const, offerNotes: "Produkty + wynagrodzenie" };
const deal = { id: "d1", creatorId: "c1", tier: "micro", email: "ola@studio.pl", emailSource: "https://olastudio.pl/kontakt", agreedRate: null } as unknown as Deal;
const ctx: GuardContext = {
  run: {
    input: { url: "https://www.lumi.pl", brief: "" },
    brand,
    locale: "pl",
    creators: [
      { id: "c1", name: "Ola Nowak", profiles: [{ platform: "instagram", url: "https://instagram.com/olanowak" }], evidence: [{ url: "https://instagram.com/p/abc", description: "rolka" }] },
      { id: "c2", name: "Kasia Wiśniewska", profiles: [], evidence: [] },
    ],
  } as never,
  deal,
  settings,
};
const check = (body: string, over: Partial<GuardContext> = {}) => checkOutbound({ body, kind: "reply" }, { ...ctx, ...over }).map((f) => f.kind);

describe("money in text", () => {
  it("reads the usual ways of writing amounts", () => {
    expect(moneyIn("Stawka 2 500 zł, a z kodem 1.200,50 PLN")).toEqual([
      { amount: 2500, currency: "PLN", text: "2 500 zł" },
      { amount: 1200.5, currency: "PLN", text: "1.200,50 PLN" },
    ]);
    expect(moneyIn("5 tys. zł albo €300 albo 40 USD").map((m) => [m.amount, m.currency])).toEqual([
      [5000, "PLN"],
      [40, "USD"],
      [300, "EUR"],
    ]);
    expect(moneyIn("mam 120 tys. obserwujących i 15% zaangażowania")).toEqual([]);
  });
});

describe("pre-send check", () => {
  it("lets an ordinary message through", () => {
    expect(check("Cześć Ola! Twoja rolka o porannej rutynie bardzo nam się spodobała. Proponujemy 2 500 zł i produkty. Szczegóły: https://lumi.pl/kampania i https://instagram.com/p/abc")).toEqual([]);
  });
  it("holds amounts above the limit, other currencies and money in a gifting-only offer", () => {
    expect(check("Możemy zapłacić 4 000 zł za rolkę.")).toEqual(["amount"]);
    expect(check("Proponujemy 500 EUR.")).toEqual(["currency"]);
    expect(check("Wyślemy produkty o wartości 300 zł.", { settings: { ...settings, offer: "gifting" } })).toEqual(["gift_amount"]);
    // The fee a person agreed to may be repeated (brief, invoice request).
    expect(check("Faktura na 3 500 zł.", { deal: { ...deal, agreedRate: { amount: 3500, currency: "PLN" } } })).toEqual([]);
  });
  it("holds commitments the offer doesn't make", () => {
    expect(check("Oczywiście, damy Ci wyłączność na 3 miesiące.")).toEqual(["commitment"]);
    expect(check("Zapłacimy z góry, bez problemu.")).toEqual(["commitment"]);
    expect(check("Gwarantujemy minimum 100 sprzedaży.")).toEqual(["commitment"]);
    expect(check("Tak, wyłączność w kategorii jest w cenie.", { settings: { ...settings, offerNotes: "Wyłączność w kategorii przez 30 dni" } })).toEqual([]);
  });
  it("holds links, addresses and phone numbers from outside", () => {
    expect(check("Zobacz https://bit.ly/xyz")).toEqual(["link"]);
    expect(check("Zobacz https://instagram.com/p/inny-post")).toEqual(["link"]);
    expect(check("Pisz na marketing@konkurencja.pl")).toEqual(["contact"]);
    expect(check("Zadzwoń: +48 600 700 800")).toEqual(["contact"]);
    expect(check("Odpisz na ola@studio.pl albo hello@lumi.pl")).toEqual([]);
  });
  it("holds another creator's name, placeholders and empty text", () => {
    expect(check("Kasia Wiśniewska też już się zgodziła!")).toEqual(["other_creator"]);
    expect(check("Cześć [Imię], mamy propozycję")).toEqual(["placeholder"]);
    expect(check("Cześć {{name}}")).toEqual(["placeholder"]);
    expect(check(`\n\n${settings.senderName}\n${settings.brandName}`)).toEqual(["empty"]);
  });
  it("doesn't read the person's own signature or the legal footer as the agent's words", () => {
    const signed = { ...settings, signature: "Anna, tel. +48 600 700 800, anna@agencja-x.pl" };
    expect(check("Dziękujemy za odpowiedź!\n\nAnna, tel. +48 600 700 800, anna@agencja-x.pl\n\n—\nPiszę, bo Twój adres jest publiczny na www.olastudio.pl", { settings: signed })).toEqual([]);
  });
});

describe("pre-send check in the negotiator loop", () => {
  beforeEach(async () => {
    process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-guard-"));
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    process.env.NABLOKI_DEMO_DAY_MS = "600000";
  });

  it("holds the agent's message for a person, who then decides; what a person approved is never held", async () => {
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    const id = run.creators.find((c) => c.name.length % 5 !== 0)!.id;
    await startOutreach(run.id, [id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 2, autonomy: { first: "veto", followUp: "auto", reply: "auto" } });
    await tick(run.id);

    // The model "wrote" a promise outside the offer into the first email, due now.
    await updateRun(run.id, (r) => {
      const m = r.outreach!.deals[0].messages[0];
      m.body = m.body.replace(/\n\n/, "\n\nDamy Ci wyłączność i 50 000 zł.\n\n");
      m.sendAt = new Date(Date.now() - 1000).toISOString();
    });
    await tick(run.id);
    let d = (await getRun(run.id))!.outreach!.deals[0];
    expect(d.messages[0].status).toBe("awaiting_approval");
    expect(d.messages[0].heldFor!.join(" ")).toMatch(/limit.*50 000 zł/);
    expect(d.messages[0].heldFor!.join(" ")).toContain("„wyłączność”");
    // It shows up in the decisions list with the reasons.
    const item = attentionItems((await getRun(run.id))!).find((i) => i.approve?.messageId === d.messages[0].id)!;
    expect(item.approve!.heldFor!.length).toBe(2);

    // The person decides: approve as is. It goes out and isn't checked again.
    await applyAction(run.id, { action: "approve", messageId: d.messages[0].id }, "boss@agency.pl");
    await tick(run.id);
    d = (await getRun(run.id))!.outreach!.deals[0];
    expect(d.messages[0]).toMatchObject({ status: "sent", approvedBy: "boss@agency.pl" });
  });
});
