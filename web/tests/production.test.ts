import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { checkContent, defaultProductionSettings, fillTemplate, isContractAcceptance, mergeReview } from "@/lib/production/policy";
import { getRun } from "@/lib/store";

const brand = { name: "Lumi", products: ["Krem SPF"], avoid: ["obietnice leczenia trądziku"], market: { country: "PL", language: "pl" } } as never;
const settings = defaultProductionSettings({ brand, locale: "pl" });

describe("content checks", () => {
  it("requires the ad disclosure and the discount code", () => {
    const r = checkContent({ submission: "Super krem!", settings, discountCode: "OLA12", avoid: [], locale: "pl" });
    expect(r.blocking).toBe(true);
    expect(r.issues.join(" ")).toContain("#reklama");
    expect(r.issues.join(" ")).toContain("OLA12");
    expect(checkContent({ submission: "Super krem! Kod OLA12 #reklama", settings, discountCode: "OLA12", avoid: [], locale: "pl" }).blocking).toBe(false);
  });
  it("flags off-limits claims and required mentions", () => {
    const r = checkContent({
      submission: "To obietnice leczenia trądziku w tydzień #reklama",
      settings: { ...settings, mustMention: ["@lumi"] },
      discountCode: null,
      avoid: ["obietnice leczenia trądziku"],
      locale: "pl",
    });
    expect(r.issues).toHaveLength(2);
  });
  it("leaves bare links to the model and the person", () => {
    expect(checkContent({ submission: "https://drive.example.com/x", settings, discountCode: "A", avoid: [], locale: "pl" }).blocking).toBe(false);
  });
  it("never lets the model approve a draft with blocking issues", () => {
    const merged = mergeReview({ verdict: "approve", issues: [], feedback: "OK!" }, { issues: ["Brak #reklama"], blocking: true }, "pl");
    expect(merged.verdict).toBe("changes");
    expect(merged.feedback).toContain("Brak #reklama");
  });
});

describe("contract helpers", () => {
  it("fills placeholders and leaves unknown ones visible", () => {
    expect(fillTemplate("{{brand}} x {{creator}} {{nope}}", { brand: "Lumi", creator: "Ola" })).toBe("Lumi x Ola {{nope}}");
  });
  it("recognises acceptance but not quoted text", () => {
    expect(isContractAcceptance("AKCEPTUJĘ")).toBe(true);
    expect(isContractAcceptance("i accept, thanks!")).toBe(true);
    expect(isContractAcceptance("Mam pytanie do punktu 3\n> odpisz AKCEPTUJĘ")).toBe(false);
  });
});

describe("producer loop (demo)", () => {
  beforeEach(async () => {
    process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-prod-"));
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    process.env.NABLOKI_DEMO_DAY_MS = "150";
    process.env.NABLOKI_DEMO_HOUR_MS = "40";
  });

  it("takes an agreed deal from details to a published post, with the contract approved by a person", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    const base = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
    await startOutreach(run.id, run.creators.slice(0, 6).map((c) => c.id), {
      ...base,
      vetoHours: 0,
      autonomy: { first: "auto", followUp: "auto", reply: "auto" },
    });

    const until = async (pred: () => Promise<boolean>, ms = 8000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        await tick(run.id);
        if (await pred()) return;
        await new Promise((r) => setTimeout(r, 25));
      }
      throw new Error("timeout");
    };
    const agreedDeal = async () => (await getRun(run.id))!.outreach!.deals.find((d) => d.production);

    // The agent never agrees on its own: a person confirms the terms it drafted.
    const toConfirm = async () => (await getRun(run.id))!.outreach!.deals.find((d) => d.escalation?.reason === "agreement");
    await until(async () => Boolean(await toConfirm()));
    const confirm = (await toConfirm())!;
    expect(confirm.status).toBe("needs_you");
    await applyAction(run.id, { action: "resolve", dealId: confirm.id, decision: "send", agreed: true }, "boss@agency.pl");

    // An agreed deal enters production and the contract waits for a person.
    await until(async () => (await agreedDeal())?.production?.task?.kind === "approve_contract");
    let deal = (await agreedDeal())!;
    expect(deal.production!.address).toBeTruthy();
    expect(deal.production!.discount?.code).toBeTruthy();
    expect(deal.production!.contract!.text).toContain("Lumi Skin");
    expect(deal.production!.contract!.text).not.toMatch(/\{\{\w+\}\}/);
    expect(deal.production!.shipping.status).toBe("ordered");

    await applyAction(run.id, { action: "approve_contract", dealId: deal.id });
    await until(async () => (await agreedDeal())?.production?.stage === "published");

    deal = (await agreedDeal())!;
    const p = deal.production!;
    expect(p.contract!.status).toBe("accepted");
    expect(p.brief?.text).toContain(p.discount!.code);
    expect(p.reviews.length).toBeGreaterThanOrEqual(1);
    expect(p.reviews.at(-1)!.verdict).toBe("approve");
    expect(p.publishedUrl).toMatch(/^https:\/\//);
    const kinds = deal.messages.filter((m) => m.status === "sent").map((m) => m.kind);
    expect(kinds).toEqual(expect.arrayContaining(["details_request", "contract", "brief", "feedback"]));
  }, 20000);
});
