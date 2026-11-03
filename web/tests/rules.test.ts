import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { checkOutbound } from "@/lib/outreach/guard";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { checkContent, defaultProductionSettings } from "@/lib/production/policy";
import { categoriesOf, contractClauses, rulesFor, rulesIssues } from "@/lib/rules";
import { getRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-rules-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
});

const brand = (category: string, products: string[], extra: Record<string, unknown> = {}) => ({ category, products, summary: "", market: { country: "PL", language: "pl" }, ...extra }) as never;

describe("which industry rules apply", () => {
  it("recognises regulated industries from the brand's description (and the model's reading)", () => {
    expect(categoriesOf(brand("Suplementy diety", ["Kolagen w proszku"]))).toEqual(["supplements"]);
    expect(categoriesOf(brand("Browar rzemieślniczy", ["Piwo IPA"]))).toEqual(["alcohol"]);
    expect(categoriesOf(brand("Online casino", ["Slots and poker"]))).toContain("gambling");
    expect(categoriesOf(brand("Pielęgnacja twarzy", ["Krem SPF 50", "Serum łagodzące"]))).toEqual([]);
    expect(categoriesOf(brand("Fintech", ["App"], { regulated: ["crypto"] }))).toEqual(["crypto"]);
  });

  it("knows where a campaign can't run at all", () => {
    expect(rulesFor(["nicotine"], "US", "en")[0].banned).not.toBeNull();
    expect(rulesFor(["alcohol"], "NO", "en")[0].banned).not.toBeNull();
    expect(rulesFor(["alcohol"], "PL", "pl")[0]).toMatchObject({ banned: null, minAge: 18, needsLegal: true });
    expect(rulesFor(["alcohol"], "US", "en")[0].minAge).toBe(21);
    expect(rulesFor(["gambling"], "IT", "it")[0].banned).not.toBeNull();
    expect(rulesFor(["otc_drugs"], "PL", "pl")[0].banned).not.toBeNull();
    expect(rulesFor(["political"], "DE", "de")[0].banned).not.toBeNull();
    expect(rulesFor(["crypto"], "GB", "en")[0].disclaimers[0]).toMatch(/^Don't invest unless you're prepared to lose all the money you invest/);
    expect(rulesFor(["supplements"], "DE", "de")[0].disclaimers).toEqual(["Nahrungsergänzungsmittel"]);
  });

  it("finds missing required text and forbidden claims in a draft", () => {
    const rules = rulesFor(["supplements"], "PL", "pl");
    expect(rulesIssues("Ten kolagen leczy stawy! #reklama", rules, true)).toEqual([expect.stringContaining("Suplement diety"), expect.stringContaining("„leczy”")]);
    expect(rulesIssues("Suplement diety. Piję go codziennie. #reklama", rules, true)).toEqual([]);
    const draft = checkContent({ submission: "Mój kolagen leczy wszystko #reklama", settings: defaultProductionSettings({ brand: { products: [], market: { language: "pl" } } as never, locale: "pl" }), discountCode: null, avoid: [], locale: "pl", rules });
    expect(draft.blocking).toBe(true);
    expect(contractClauses(rulesFor(["alcohol"], "PL", "pl"), "pl")[0]).toContain("ukończone 18 lat");
  });

  it("holds our own message with a forbidden claim before it's sent", () => {
    const run = { input: { url: "https://x.pl" }, brand: brand("Inwestycje", ["Fundusz inwestycyjny"]), creators: [], locale: "pl" } as never;
    const settings = { ...defaultSettings({ brand: { name: "X", market: { country: "PL", language: "pl" } } as never, currency: "PLN", locale: "pl" }), rules: { categories: ["finance"], confirmedAt: "x" } } as never;
    const deal = { creatorId: "c", tier: "micro", agreedRate: null, email: "a@b.pl" } as never;
    const flags = checkOutbound({ body: "Cześć! Nasz fundusz to gwarantowany zysk co miesiąc.", kind: "reply" }, { run, deal, settings });
    expect(flags.map((f) => f.kind)).toContain("claim");
  });
});

describe("a campaign in a regulated industry", () => {
  async function prepared(brief: string) {
    const created = await createNewRun({ url: "https://example.com", brief, locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    return { run, settings: { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } } as const };
  }

  it("a banned one never starts, even with the category unticked", async () => {
    const { run, settings } = await prepared("Sklep z e-papierosami (vape)");
    await expect(startOutreach(run.id, [run.creators[0].id], { ...settings, rules: { categories: [], confirmedAt: new Date().toISOString() } })).rejects.toThrow("category_banned");
  });

  it("starts only after a person confirmed the rules; the agreement and the content check carry them", async () => {
    const { run, settings } = await prepared("Suplementy diety z kolagenem");
    expect(categoriesOf(run.brand!)).toEqual(["supplements"]);
    await expect(startOutreach(run.id, run.creators.slice(0, 4).map((c) => c.id), settings)).rejects.toThrow("rules_not_confirmed");
    await startOutreach(run.id, run.creators.slice(0, 4).map((c) => c.id), { ...settings, rules: { categories: ["supplements"], confirmedAt: new Date().toISOString() } });

    const end = Date.now() + 15000;
    let reviewed = null;
    while (Date.now() < end && !reviewed) {
      await tick(run.id);
      const r = (await getRun(run.id))!;
      for (const d of r.outreach!.deals) {
        if (d.escalation?.reason === "agreement" && !d.production) await applyAction(run.id, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@x.pl");
        if (d.production?.task?.kind === "approve_contract") {
          // The agreement names the required text, and the card says which rules were added.
          expect(d.production.contract!.text).toContain("„Suplement diety”");
          const card = decisionsFor(r, { locale: "pl" }).find((x) => x.kind === "contract" && x.dealId === d.id)!;
          expect(card.facts.find((f) => f.label === "Zasady branży dodane do umowy")?.value).toBe("Suplementy diety");
          await applyAction(run.id, { action: "approve_contract", dealId: d.id }, "boss@x.pl");
        }
      }
      reviewed = r.outreach!.deals.find((d) => d.production?.reviews.length)?.production!.reviews[0] ?? null;
      await new Promise((res) => setTimeout(res, 25));
    }
    // The demo creator's draft doesn't say "Suplement diety": the check asks for it.
    expect(reviewed).not.toBeNull();
    expect(reviewed!.verdict).not.toBe("approve");
    expect(reviewed!.issues.join(" ")).toContain("Suplement diety");
  }, 20000);
});
