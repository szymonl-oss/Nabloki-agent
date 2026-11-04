import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { billingFlags, decisionsFor } from "@/lib/decisions";
import { fromManager, rateCardFromText } from "@/lib/managers";
import { applyAction } from "@/lib/outreach/actions";
import { demoOutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";
import { setMailerForTests, setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import { newMessage } from "@/lib/outreach/state";
import { payeeClauses, requiredDocs, vatIdLooksValid } from "@/lib/payees";
import { ensurePortal, portalView } from "@/lib/portal";
import { PortalError, portalAction } from "@/lib/portal/actions";
import { getRun, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-pay-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});
afterEach(() => {
  setMailerForTests(null);
  setOutreachEngineForTests(null);
});

const kinds = (payer: string, form: "individual" | "company", country: string) => requiredDocs(payer, { form, country }).map((d) => d.kind);

describe("who is paid and which papers the brand needs", () => {
  it("depends on both countries and on the creator being a person or a company", () => {
    expect(kinds("US", "individual", "US")).toEqual(["w9"]);
    expect(kinds("US", "individual", "PL")).toEqual(["w8ben"]);
    expect(kinds("US", "company", "DE")).toEqual(["company_id", "w8bene"]);
    expect(kinds("DE", "company", "FR")).toEqual(["company_id", "vat_id"]);
    expect(kinds("DE", "company", "DE")).toEqual(["company_id"]);
    expect(kinds("PL", "individual", "PL")).toEqual(["pl_tax_data"]);
    expect(kinds("PL", "individual", "DE")).toEqual(["tax_residence"]);
    expect(kinds("GB", "individual", "GB")).toEqual([]);
  });

  it("the agreement names the right form of payment", () => {
    expect(payeeClauses("DE", { form: "company", legalName: "Studio Ola", country: "FR", docs: {} }, "pl").join(" ")).toContain("odwrotne obciążenie");
    expect(payeeClauses("PL", { form: "individual", legalName: "Ola Nowak", country: "PL", docs: {} }, "pl").join(" ")).toMatch(/Umowa o dzieło.*PIT-11/);
    expect(payeeClauses("US", { form: "individual", legalName: "Ola", country: "PL", docs: {} }, "en").join(" ")).toContain("Form W-8BEN");
    expect(payeeClauses("PL", null, "pl")[0]).toContain("w panelu współpracy");
    expect(vatIdLooksValid("DE 123456789")).toBe(true);
    expect(vatIdLooksValid("123")).toBe(false);
  });
});

async function paidDeal(payer = "DE") {
  const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "EUR", locale: "pl" }), vetoHours: 0 });
  await updateRun(run.id, (r) => {
    r.outreach!.paused = true;
    r.brand!.market = { country: payer, language: "de" } as never;
    const d = r.outreach!.deals[0];
    d.status = "agreed";
    d.email = "ola@example.com";
    d.agreedRate = { amount: 1000, currency: "EUR" } as never;
    d.messages = [];
    d.production = {
      stage: "published", address: "x", postingDate: null, contract: { text: "", status: "accepted" }, shipping: { status: "shipped", orderRef: null }, discount: null, brief: null,
      draftDueAt: null, publishDueAt: null, remindersSent: 0, reviews: [], publishedUrl: "https://example.com/p", task: { kind: "pay_invoice", note: "" },
      results: { publishedAt: "", snapshots: [], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "received", amount: 1000, currency: "EUR", reading: { amount: 1000, currency: "EUR", account: "DE89370400440532013000", accountKind: "iban", payee: null, number: "1", source: "text" } }, rating: null, nextOfferDrafted: false },
    };
  });
  return run.id;
}

describe("billing details in the creator's hub", () => {
  it("a payment waits for the details and the papers; then it can go in the pack", async () => {
    const runId = await paidDeal("DE");
    const card = async () => decisionsFor((await getRun(runId))!, { locale: "pl" }).find((d) => d.kind === "invoice")!;
    expect((await card()).flags.join(" ")).toContain("nie podał jeszcze danych do rozliczenia");
    expect((await card()).batch).toBeNull();

    const rec = await ensurePortal((await getRun(runId))!, (await getRun(runId))!.outreach!.deals[0].id);
    const view = portalView((await getRun(runId))!, (await getRun(runId))!.outreach!.deals[0], null);
    expect(view.billing).toMatchObject({ payee: null, docs: [] });

    await portalAction(rec, { type: "payee", form: "company", legalName: "Studio Ola SARL", country: "FR", taxId: "FR-123", vatId: null });
    let deal = (await getRun(runId))!.outreach!.deals[0];
    expect(billingFlags((await getRun(runId))!, deal, true)).toEqual([expect.stringContaining("Numer VAT UE")]);
    await expect(portalAction(rec, { type: "payee_doc", kind: "vat_id", value: "123", file: null })).rejects.toThrow(PortalError);
    await portalAction(rec, { type: "payee_doc", kind: "vat_id", value: "FR12345678901", file: null });
    deal = (await getRun(runId))!.outreach!.deals[0];
    expect(deal.payee!.docs.vat_id?.value).toBe("FR12345678901");
    expect((await card()).flags).toEqual([]);
    expect((await card()).batch).toBe("payments");
    await applyAction(runId, { action: "mark_paid", dealId: deal.id }, "boss@x.pl");
  });
});

describe("a manager answering for the creator", () => {
  it("is recognised by their words or another address; their rate card is read from the email", () => {
    expect(fromManager({ from: "ola@example.com", creatorEmail: "ola@example.com", text: "Hej, chętnie!" })).toBeNull();
    expect(fromManager({ from: "booking@agency.com", creatorEmail: "ola@example.com", text: "Hi!" })).toEqual({ byWords: false, otherAddress: true });
    expect(fromManager({ from: "ola@example.com", creatorEmail: "ola@example.com", text: "Dzień dobry, piszę w imieniu Oli." })?.byWords).toBe(true);
    expect(rateCardFromText("Nasze stawki:\nReel: 3 000 zł\nStory 800 zł\n> Reel 1 zł", "PLN")).toEqual([
      { format: "Reel", amount: 3000, currency: "PLN" },
      { format: "Story", amount: 800, currency: "PLN" },
    ]);
  });

  it("from then on our replies go to the manager, and the card says who's writing and their rates", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    const sent: string[] = [];
    let inbox: { from: string; subject: string; text: string; messageId: string; inReplyTo: string; references: string[]; date: string }[] = [];
    setOutreachEngineForTests(demoOutreachEngine);
    setMailerForTests({ send: async (mail) => (sent.push(mail.to), { messageId: `<out-${sent.length}@brand.pl>` }), fetch: async () => inbox });
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "approve", followUp: "approve", reply: "approve" } });
    await updateRun(run.id, (r) => {
      r.demo = false;
      const d = r.outreach!.deals[0];
      d.email = "ola@creator.pl";
      d.status = "contacted";
      d.messages = [newMessage({ direction: "out", kind: "first", subject: "Współpraca", body: "Cześć Ola!", status: "sent", sendAt: null, sentAt: new Date().toISOString(), messageId: "<first@brand.pl>" })];
    });
    inbox = [{ from: "booking@talents.pl", subject: "Re: Współpraca", text: "Dzień dobry, reprezentuję Olę.\nNasze stawki:\nReel: 2 500 zł\nStory: 700 zł", messageId: "<m1@talents.pl>", inReplyTo: "<first@brand.pl>", references: [], date: new Date().toISOString() }];
    await tick(run.id);
    inbox = [];
    const deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.manager).toMatchObject({ email: "booking@talents.pl", byWords: true, rateCard: [{ format: "Reel", amount: 2500, currency: "PLN" }, { format: "Story", amount: 700, currency: "PLN" }] });

    const card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((d) => d.dealId === deal.id && (d.kind === "escalation" || d.kind === "message" || d.kind === "agreement"))!;
    expect(card.facts.find((f) => f.label === "Kto odpisuje")?.value).toContain("booking@talents.pl");
    expect(card.facts.some((f) => f.label === "Cennik: Reel")).toBe(true);
    expect(card.options[0].effects.join(" ")).not.toContain("ola@creator.pl");

    // The person approves: the reply goes to the manager.
    if (card.kind === "message") await applyAction(run.id, card.options[0].actions[0], "boss@x.pl");
    else await applyAction(run.id, { action: "resolve", dealId: deal.id, decision: "send", body: "Dziękujemy, wracamy z propozycją." }, "boss@x.pl");
    await tick(run.id);
    expect(sent).toContain("booking@talents.pl");
    expect(sent).not.toContain("ola@creator.pl");
  });
});
