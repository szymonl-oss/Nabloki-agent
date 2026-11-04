import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { collabClauses, collabIssues } from "@/lib/collabTypes";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import type { OutreachSettings } from "@/lib/outreach/schemas";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { portalView } from "@/lib/portal";
import { productionStep } from "@/lib/production/runner";
import type { Production } from "@/lib/production/schemas";
import { buildReport } from "@/lib/results/policy";
import { resultsStep } from "@/lib/results/runner";
import { getRun, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-ct-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
});

describe("what the agreement says for each kind of collaboration", () => {
  const base = { currency: "PLN" } as Pick<OutreachSettings, "currency">;
  it("UGC licence, ambassador months, commission, giveaway rules, ads from the creator's account", () => {
    expect(collabClauses({ ...base, collab: "ugc", ugcMonths: 6 }, "pl")[0]).toMatch(/nie publikuje[\s\S]*licencji[\s\S]*6 miesięcy/);
    expect(collabClauses({ ...base, collab: "ambassador", months: 4 }, "en")[0]).toContain("4 months");
    expect(collabClauses({ ...base, collab: "affiliate", commissionPercent: 15 }, "pl")[0]).toContain("15% wartości sprzedaży");
    expect(collabClauses({ ...base, collab: "giveaway", giveawayPrize: "3 zestawy" }, "pl")[0]).toMatch(/Regulamin konkursu[\s\S]*3 zestawy[\s\S]*nie jest sponsorowany/);
    expect(collabClauses({ ...base, collab: "post", whitelistDays: 30 }, "pl")).toEqual([expect.stringContaining("przez 30 dni")]);
    expect(collabClauses({ ...base }, "pl")).toEqual([]);
  });
  it("a giveaway post must mention the rules", () => {
    expect(collabIssues("Wygraj zestaw! #reklama", { collab: "giveaway" }, true)).toHaveLength(1);
    expect(collabIssues("Wygraj zestaw! Regulamin w bio #reklama", { collab: "giveaway" }, true)).toEqual([]);
  });
});

async function campaign(patch: Partial<OutreachSettings>, creators = 4) {
  const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  const base = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
  await startOutreach(run.id, run.creators.slice(0, creators).map((c) => c.id), { ...base, vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" }, ...patch });
  return run.id;
}

async function until(runId: string, pred: () => Promise<boolean>, ms = 15000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await tick(runId);
    for (const d of (await getRun(runId))!.outreach!.deals) {
      if (d.escalation?.reason === "agreement" && !d.production) await applyAction(runId, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@x.pl");
      if (d.production?.task?.kind === "approve_contract") await applyAction(runId, { action: "approve_contract", dealId: d.id }, "boss@x.pl");
    }
    if (await pred()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timeout");
}

describe("UGC: content for the brand's ads", () => {
  it("ends with the content delivered: no publication to wait for, no ad label required, licence in the agreement", async () => {
    const runId = await campaign({ collab: "ugc", ugcMonths: 12, whitelistDays: 0 });
    const delivered = async () => (await getRun(runId))!.outreach!.deals.find((d) => d.production?.delivered);
    await until(runId, async () => Boolean(await delivered()));
    const d = (await delivered())!;
    const p = d.production!;
    expect(p.stage).toBe("published");
    expect(p.publishedUrl).toBeNull();
    expect(p.contract!.text).toContain("licencji");
    expect(p.reviews.at(-1)!.verdict).toBe("approve");
    expect(p.reviews.flatMap((r) => r.issues).join(" ")).not.toMatch(/oznaczenia reklamy/);
    expect(d.messages.some((m) => m.kind === "stats_request")).toBe(false);
  }, 20000);
});

describe("an event: coverage without a draft", () => {
  it("after the brief the creator can post right away", async () => {
    const runId = await campaign({ collab: "event", reward: "event", facts: { when: "20 listopada, 19:00", where: "Kraków, Hala 1" } });
    const briefed = async () => (await getRun(runId))!.outreach!.deals.find((d) => d.production?.brief);
    await until(runId, async () => Boolean((await briefed())?.messages.some((m) => m.kind === "brief" && m.status === "sent")));
    const d = (await briefed())!;
    expect(d.production!.stage).toBe("approved");
    expect(d.production!.reviews).toEqual([]);
    const run = (await getRun(runId))!;
    expect(portalView(run, d, null)).toMatchObject({ collab: "event", canPublish: true });
  }, 20000);
});

/** One collaboration already published, with its results, for the monthly steps. */
async function published(patch: Partial<OutreachSettings>, results: Partial<NonNullable<Production["results"]>>) {
  const runId = await campaign(patch, 1);
  await updateRun(runId, (r) => {
    r.outreach!.paused = true;
    const d = r.outreach!.deals[0];
    d.status = "agreed";
    d.email = "ola@example.com";
    d.messages = [];
    d.production = {
      stage: "published",
      address: "x",
      postingDate: null,
      contract: { text: "umowa", status: "accepted" },
      shipping: { status: "shipped", orderRef: null },
      discount: { code: "OLA15", percent: 15, source: "local" },
      brief: { text: "brief", sentAt: null },
      draftDueAt: null,
      publishDueAt: null,
      remindersSent: 1,
      reviews: [{ id: "r", at: "", submission: "s", verdict: "approve", issues: [], feedback: "" }],
      publishedUrl: "https://example.com/p/1",
      task: null,
      results: { publishedAt: new Date(Date.now() - 40 * 150).toISOString(), snapshots: [], checkpointsDone: [1, 7, 30], statsRequestedAt: "x", invoice: { status: "not_needed", amount: null, currency: null }, rating: null, nextOfferDrafted: false, ...results },
    };
  });
  return runId;
}

describe("an ambassador: one month after another", () => {
  it("after a settled month the next one starts with a new brief; the report keeps every month", async () => {
    const runId = await published({ collab: "ambassador", months: 3 }, { invoice: { status: "paid", amount: 1000, currency: "PLN" } });
    await updateRun(runId, (r) => {
      r.outreach!.deals[0].agreedRate = { amount: 1000, currency: "PLN" } as never;
    });
    await resultsStep(runId);
    let p = (await getRun(runId))!.outreach!.deals[0].production!;
    expect(p).toMatchObject({ cycle: 2, stage: "contract", brief: null, publishedUrl: null, reviews: [] });
    expect(p.pastResults).toHaveLength(1);
    await productionStep(runId);
    p = (await getRun(runId))!.outreach!.deals[0].production!;
    expect(p.brief?.text).toBeTruthy();
    expect(p.stage).toBe("content");
    const report = buildReport((await getRun(runId))!);
    expect(report.creators.map((c) => c.creatorName)).toEqual([expect.stringMatching(/\(1\)$/)]);
  });

  it("stops after the agreed number of months", async () => {
    const runId = await published({ collab: "ambassador", months: 2 }, { invoice: { status: "paid", amount: 1000, currency: "PLN" } });
    await updateRun(runId, (r) => {
      r.outreach!.deals[0].production!.cycle = 2;
    });
    await resultsStep(runId);
    expect((await getRun(runId))!.outreach!.deals[0].production!.cycle).toBe(2);
  });
});

describe("a commission on sales", () => {
  it("after 30 days the agent works out the commission in code and asks for an invoice for it", async () => {
    const runId = await published({ collab: "affiliate", commissionPercent: 15 }, { snapshots: [{ at: "", source: "shopify", views: null, likes: null, comments: null, orders: 8, revenue: 2000, currency: "PLN" }] });
    await updateRun(runId, (r) => {
      r.outreach!.deals[0].tracking = { code: "abc12x", clicks: 40, conversions: 2, value: 400, byType: {} };
    });
    await resultsStep(runId);
    const d = (await getRun(runId))!.outreach!.deals[0];
    expect(d.production!.results!.commission).toEqual({ revenue: 2400, percent: 15, amount: 360, currency: "PLN" });
    expect(d.production!.results!.invoice).toMatchObject({ status: "requested", amount: 360 });
    expect(d.messages.find((m) => m.kind === "invoice_request")!.body).toContain("360 PLN");
    expect(buildReport((await getRun(runId))!).creators[0].cost).toBe(360);
  });
});

describe("ads from the creator's account", () => {
  it("is a separate term the person sees on the agreement card, never approved in a pack", async () => {
    const runId = await campaign({ whitelistDays: 30 });
    const drafted = async () => (await getRun(runId))!.outreach!.deals.find((d) => d.production?.contract?.status === "draft");
    const end = Date.now() + 15000;
    while (!(await drafted()) && Date.now() < end) {
      await tick(runId);
      for (const d of (await getRun(runId))!.outreach!.deals) if (d.escalation?.reason === "agreement" && !d.production) await applyAction(runId, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@x.pl");
      await new Promise((r) => setTimeout(r, 25));
    }
    const d = (await drafted())!;
    expect(d.production!.contract!.text).toContain("przez 30 dni od publikacji");
    const card = decisionsFor((await getRun(runId))!, { locale: "pl" }).find((x) => x.kind === "contract" && x.dealId === d.id)!;
    expect(card.flags.join(" ")).toContain("reklamy z konta twórcy");
    expect(card.batch).toBeNull();
  }, 20000);
});
