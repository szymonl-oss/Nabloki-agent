import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as benchmarksRoute } from "@/app/api/benchmarks/route";
import { GET as offerGet, PUT as offerPut } from "@/app/api/runs/[id]/offer/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import type { Run } from "@/lib/agent/schemas";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { computeBenchmarks, rateHint, suggestedLimits, type Sample } from "@/lib/benchmarks";
import { forecast } from "@/lib/benchmarks/forecast";
import { tools } from "@/lib/chat/tools";
import { demoOutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";
import { setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import { createShare } from "@/lib/share";
import { reportView, shareViewFor } from "@/lib/share/view";
import { getRun, updateRun } from "@/lib/store";
import { getWorkspace } from "@/lib/workspace";

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-bench-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "600000";
  process.env.NABLOKI_DEMO_HOUR_MS = "1000";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
});
afterEach(() => setOutreachEngineForTests(null));

const sample = (over: Partial<Sample>): Sample => ({ tier: "micro", platform: "instagram", niche: "beauty", currency: "PLN", agreed: 1000, asked: null, views: null, orders: null, revenue: null, cost: 1000, ...over });

describe("benchmarks", () => {
  it("uses the agency's own fees once it has enough, the market until then", () => {
    const few = computeBenchmarks([sample({ agreed: 900, cost: 900 }), sample({ agreed: 1100, cost: 1100 })], "PLN");
    const micro = few.tiers.find((t) => t.tier === "micro")!;
    expect(micro.agreed).toMatchObject({ n: 2, median: 1000 });
    expect(micro.typical).toEqual({ amount: 1500, source: "market" });
    expect(rateHint(few, "micro")).toContain("estimate");

    const many = computeBenchmarks([800, 1000, 1200, 1400, 2000].map((a) => sample({ agreed: a, cost: a })), "PLN");
    const m = many.tiers.find((t) => t.tier === "micro")!;
    expect(m.agreed).toEqual({ n: 5, low: 1000, median: 1200, high: 1400 });
    expect(m.typical).toEqual({ amount: 1200, source: "agency" });
    expect(rateHint(many, "micro")).toContain("usually agrees 1200 PLN");
    expect(suggestedLimits(many)).toMatchObject({ micro: 1400, nano: 600 });
  });

  it("keeps currencies and platforms apart, and computes CPM, views and ROAS", () => {
    const samples = [
      sample({ agreed: 1000, cost: 1000, views: 20_000, revenue: 3000 }),
      sample({ agreed: 2000, cost: 2000, views: 40_000, revenue: 2000 }),
      sample({ agreed: 1500, cost: 1500, views: 30_000, revenue: 4500 }),
      sample({ agreed: 500, cost: 500, currency: "EUR" }),
      sample({ agreed: 9000, cost: 9000, platform: "youtube", tier: "mid" }),
    ];
    const ig = computeBenchmarks(samples, "PLN", "instagram");
    expect(ig.collaborations).toBe(3);
    expect(ig.currencies).toEqual(["EUR", "PLN"]);
    const micro = ig.tiers.find((t) => t.tier === "micro")!;
    expect(micro.cpm!.median).toBe(50);
    expect(micro.views!.median).toBe(30_000);
    expect(ig.roas).toEqual({ n: 3, low: 2, median: 3, high: 3 });
    expect(ig.tiers.find((t) => t.tier === "mid")!.agreed).toBeNull();
    // Market estimates follow the market of the currency: Polish rates stay as they were,
    // the euro area and the US are higher, emerging markets lower.
    const microAt = (cur: string) => computeBenchmarks([], cur).tiers.find((t) => t.tier === "micro")!.market!.median;
    expect(microAt("PLN")).toBe(1500);
    expect(microAt("EUR")).toBeGreaterThan(500);
    expect(microAt("USD")).toBeGreaterThan(microAt("EUR"));
    expect(microAt("INR")).toBeGreaterThan(0);
  });

  it("the forecast fills the budget with liked, best-fitting creators and gives ranges", () => {
    const creator = (id: string, tier: "nano" | "micro" | "mid", fit: number, vote: "up" | null = null, rate: number | null = null) => ({
      id, name: id, campaignId: "k", tier, fitScore: fit, vote, archived: false, estimatedRate: rate ? { currency: "PLN", min: rate, max: rate } : null,
      profiles: [{ platform: "instagram", url: `https://instagram.com/${id}`, handle: id, followers: null, avgViews: id === "a" ? 50_000 : null, verified: true }],
    });
    const run = {
      campaigns: [{ id: "k", name: "Kampania", archived: false, vote: null, budget: { currency: "PLN", small: 1, medium: 1, large: 1 } }],
      creators: [creator("a", "micro", 60, "up", 2000), creator("b", "mid", 95), creator("c", "nano", 80), creator("d", "micro", 70, null, 1200)],
    } as unknown as Run;
    const b = computeBenchmarks([], "PLN");
    const f = forecast(run, 4000, b);
    // Liked first (a: 2000 from the agent's estimate), then by fit: b (mid, 6000) doesn't fit, c (nano 600), d (1200).
    expect(f.creators.map((c) => c.id)).toEqual(["a", "c", "d"]);
    expect(f.spend).toBe(3800);
    expect(f.creators[0]).toMatchObject({ costSource: "estimate", views: 50_000, viewsSource: "profile" });
    expect(f.creators[1]).toMatchObject({ costSource: "market", viewsSource: "market" });
    expect(f.views.mid).toBe(68_000);
    expect(f.views.low).toBeLessThan(f.views.mid);
    expect(f.revenue).toBeNull();
    expect(f.basis.marketTiers).toEqual(["nano", "micro"]);
    expect(f.basis).toMatchObject({ sources: ["cost_estimate", "cost_market", "views_market", "views_profile"], salesFrom: null });

    const withSales = computeBenchmarks([1, 2, 3].map((i) => sample({ revenue: 2000 * i, cost: 1000, agreed: 1000 })), "PLN");
    expect(forecast(run, 4000, withSales).revenue).toEqual({ low: 11_400, mid: 15_200, high: 19_000 });
  });
});

describe("offer for the client", () => {
  async function setup() {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
    await fillGaps(created.id);
    return { boss, run: (await getRun(created.id))!, cookie: `${SESSION_COOKIE}=${await createSession(boss)}` };
  }
  const ctx = (id: string) => ({ params: Promise.resolve({ id }) });

  it("previews and saves a budget; the client sees it only when shown, without fees unless prices are on", async () => {
    const { run, cookie, boss } = await setup();
    const preview = await (await offerGet(new Request(`http://localhost/api/runs/${run.id}/offer?budget=20000`, { headers: { cookie } }), ctx(run.id))).json();
    expect(preview.offer).toBeNull();
    expect(preview.forecast.spend).toBeLessThanOrEqual(20000);
    expect(preview.forecast.creators.length).toBeGreaterThan(0);

    const share = await createShare({ runId: run.id, workspaceId: boss.workspaceId!, createdBy: boss.email, showPrices: false, showResults: true });
    const ws = await getWorkspace(boss.workspaceId!);
    expect((await shareViewFor((await getRun(run.id))!, share.share, ws)).offer).toBeNull();

    const put = (body: object) => offerPut(new Request(`http://localhost/api/runs/${run.id}/offer`, { method: "PUT", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }), ctx(run.id));
    expect((await put({ budget: -5, currency: "PLN", showToClient: true })).status).toBe(400);
    expect((await put({ budget: 20000, currency: "pln", showToClient: true })).status).toBe(200);
    const saved = (await getRun(run.id))!;
    expect(saved.offer).toMatchObject({ budget: 20000, currency: "PLN", showToClient: true });

    const view = (await shareViewFor(saved, share.share, ws)).offer!;
    expect(view).toMatchObject({ budget: 20000, currency: "PLN", cpm: null });
    expect(view.byTier.every((t) => t.spend === null)).toBe(true);
    expect(JSON.stringify(view)).not.toContain(saved.creators[0].name);
    expect((await reportView(saved, ws, true)).offer!.byTier.some((t) => t.spend !== null)).toBe(true);

    const stranger = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite("boss@agency.pl", null)).code });
    const foreign = `${SESSION_COOKIE}=${await createSession(stranger)}`;
    expect((await offerGet(new Request("http://localhost/x", { headers: { cookie: foreign } }), ctx(run.id))).status).toBe(404);
  });

  it("the chat answers 'what do we get for 15k?' and the rates page works per agency", async () => {
    const { run, cookie } = await setup();
    const reply = await tools.forecast({ runId: run.id, locale: "pl", work: [], cards: [] }, { budget: 15000 });
    expect(reply).toMatch(/Za 15\s000\s+zł: \d+ twórców/);
    expect((await getRun(run.id))!.offer).toMatchObject({ budget: 15000, showToClient: false });

    const res = await benchmarksRoute(new Request("http://localhost/api/benchmarks?currency=PLN", { headers: { cookie } }));
    const body = await res.json();
    expect(body.benchmarks.tiers).toHaveLength(4);
    expect(body.limits).toMatchObject({ micro: 1500 });
    expect((await benchmarksRoute(new Request("http://localhost/api/benchmarks"))).status).toBe(401);
  });

  it("the negotiator sees what the agency usually pays for the tier", async () => {
    const { run } = await setup();
    const seen: (string | null | undefined)[] = [];
    setOutreachEngineForTests({ ...demoOutreachEngine, analyzeReply: async (c) => (seen.push(c.benchmark), demoOutreachEngine.analyzeReply(c)) });
    const base = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
    await startOutreach(run.id, [run.creators[0].id], { ...base, vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
    await updateRun(run.id, (r) => {
      const d = r.outreach!.deals[0];
      d.email = "x@example.com";
      d.status = "contacted";
      d.messages = [{ id: "m1", direction: "out", kind: "first", subject: "Hej", body: "…", createdAt: new Date(0).toISOString(), sendAt: null, sentAt: new Date(0).toISOString(), status: "sent", messageId: "<m1@x>", error: null }];
    });
    // Demo creators answer half a demo "day" after our message: make that now.
    process.env.NABLOKI_DEMO_DAY_MS = "10";
    await tick(run.id);
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]).toMatch(/market rate for \w+ creators/);
  });
});
