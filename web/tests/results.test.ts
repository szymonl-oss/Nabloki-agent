import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import type { Deal } from "@/lib/outreach/schemas";
import { buildReport, parseCount, rateCollaboration } from "@/lib/results/policy";
import type { Results } from "@/lib/results/schemas";
import { getRun } from "@/lib/store";

describe("parseCount", () => {
  it("reads the ways creators write numbers", () => {
    expect(parseCount("48 200")).toBe(48200);
    expect(parseCount("48,2 tys.")).toBe(48200);
    expect(parseCount("48.2K")).toBe(48200);
    expect(parseCount("1,2 mln")).toBe(1200000);
    expect(parseCount("3,100")).toBe(3100);
    expect(parseCount("abc")).toBeNull();
  });
});

const deal = (fee: number | null): Deal =>
  ({ id: "d", creatorName: "Ola", agreedRate: fee ? { amount: fee, currency: "PLN" } : null, production: { reviews: [{ verdict: "approve" }], task: null } }) as never;
const results = (snaps: Partial<Results["snapshots"][number]>[]): Results => ({
  publishedAt: "",
  snapshots: snaps.map((s) => ({ at: "", source: "shopify", views: null, likes: null, comments: null, orders: null, revenue: null, currency: "PLN", ...s })),
  checkpointsDone: [7],
  statsRequestedAt: null,
  invoice: { status: "not_needed", amount: null, currency: null },
  rating: null,
  nextOfferDrafted: false,
});

describe("rateCollaboration", () => {
  it("makes high-return creators ambassadors", () => {
    const r = rateCollaboration(deal(1000), results([{ orders: 20, revenue: 3800 }, { source: "creator", views: 60000 }]), "pl");
    expect(r.label).toBe("ambassador");
    expect(r.reasons.join(" ")).toContain("3.8×");
  });
  it("marks loss-making ones as not worth repeating", () => {
    const r = rateCollaboration({ ...deal(5000), production: { reviews: [{ verdict: "changes" }, { verdict: "changes" }], task: null } } as never, results([{ orders: 2, revenue: 400 }]), "en");
    expect(r.label).toBe("no_repeat");
  });
});

describe("buildReport", () => {
  it("computes totals, CPA and ROAS in code", () => {
    const run = {
      campaigns: [{ id: "c", name: "K" }],
      outreach: {
        settings: { currency: "PLN" },
        deals: [
          { ...deal(1000), campaignId: "c", production: { reviews: [], task: null, results: results([{ orders: 10, revenue: 2000 }, { source: "creator", views: 50000 }]) } },
          { ...deal(500), id: "e", campaignId: "c", production: { reviews: [], task: null, results: results([{ orders: 0, revenue: 0 }]) } },
        ],
      },
    } as never;
    const rep = buildReport(run);
    expect(rep.totals).toMatchObject({ cost: 1500, orders: 10, revenue: 2000, published: 2 });
    expect(rep.totals.cpa).toBe(150);
    expect(rep.totals.roas).toBeCloseTo(1.333, 2);
    expect(rep.creators[0].cpm).toBe(20);
  });
});

describe("after publication (demo)", () => {
  beforeEach(async () => {
    process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-res-"));
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    process.env.NABLOKI_DEMO_DAY_MS = "120";
    process.env.NABLOKI_DEMO_HOUR_MS = "30";
  });

  it("collects results, requests the invoice, waits for a person to pay and rates the collaboration", async () => {
    const created = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, run.creators.slice(0, 6).map((c) => c.id), {
      ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }),
      vetoHours: 0,
      autonomy: { first: "auto", followUp: "auto", reply: "auto" },
    });
    const getDeal = async () => (await getRun(run.id))!.outreach!.deals.find((d) => d.production);
    const until = async (pred: (d: Deal | undefined) => boolean, ms = 12000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        await tick(run.id);
        // A person confirms the deal the creator accepted, then approves the contract.
        const toConfirm = (await getRun(run.id))!.outreach!.deals.find((x) => x.escalation?.reason === "agreement");
        if (toConfirm && !(await getDeal())) await applyAction(run.id, { action: "resolve", dealId: toConfirm.id, decision: "send", agreed: true }, "boss@agency.pl");
        const d = await getDeal();
        if (d?.production?.task?.kind === "approve_contract") await applyAction(run.id, { action: "approve_contract", dealId: d.id });
        if (pred(await getDeal())) return;
        await new Promise((r) => setTimeout(r, 20));
      }
      throw new Error("timeout");
    };

    await until((d) => d?.production?.task?.kind === "pay_invoice");
    let d = (await getDeal())!;
    expect(d.production!.results!.invoice.status).toBe("received");
    // Money is never paid automatically.
    await new Promise((r) => setTimeout(r, 200));
    await tick(run.id);
    expect((await getDeal())!.production!.results!.invoice.status).toBe("received");
    await applyAction(run.id, { action: "mark_paid", dealId: d.id });

    await until((x) => Boolean(x?.production?.results?.rating));
    d = (await getDeal())!;
    const r = d.production!.results!;
    expect(r.invoice.status).toBe("paid");
    expect(r.snapshots.some((s) => s.source === "shopify")).toBe(true);
    expect(r.snapshots.some((s) => s.source === "creator" && s.views !== null)).toBe(true);
    expect(["ambassador", "one_off", "no_repeat"]).toContain(r.rating!.label);
    if (r.rating!.label === "ambassador") {
      expect(d.messages.find((m) => m.kind === "next_offer")?.status).toBe("awaiting_approval");
    }
    const report = buildReport((await getRun(run.id))!);
    expect(report.totals.published).toBeGreaterThanOrEqual(1);
  }, 30000);
});
