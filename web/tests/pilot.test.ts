import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { GET as overviewRoute } from "@/app/api/admin/overview/route";
import { GET as readinessRoute } from "@/app/api/admin/readiness/route";
import { POST as feedbackRoute } from "@/app/api/feedback/route";
import { ownerOverview } from "@/lib/admin";
import { createNewRun, fillGaps, prepareRound, setEngineForTests } from "@/lib/agent/pipeline";
import { demoEngine } from "@/lib/agent/demo-engine";
import { budgetState, costOf, flushUsage, recordUsage, withUsageScope } from "@/lib/agent/usage";
import { modelFor } from "@/lib/agent/llm";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { pilotNumbers, readiness } from "@/lib/pilot";
import { getRun, updateRun } from "@/lib/store";
import { getWorkspace, updateWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-pilot-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "owner@nabloki.test";
});
afterEach(() => {
  delete process.env.NABLOKI_MODEL_LIGHT;
  delete process.env.ANTHROPIC_API_KEY;
  delete process.env.NABLOKI_AI_BUDGET_USD;
});

describe("what the AI costs", () => {
  it("prices tokens, cache and web searches per model", () => {
    expect(costOf("claude-opus-5-5", { input_tokens: 1e6, output_tokens: 1e6 })).toBeCloseTo(24);
    expect(costOf("claude-haiku-5-5", { input_tokens: 1e6, output_tokens: 1e6 })).toBeCloseTo(0.6);
    expect(costOf("claude-opus-5-5", { cache_read_input_tokens: 1e6, server_tool_use: { web_search_requests: 10 } })).toBeCloseTo(0.3);
  });

  it("simple jobs use the lighter model, which the environment can change", () => {
    expect(modelFor("translate")).toBe("claude-haiku-5-5");
    expect(modelFor("read_invoice")).toBe("claude-haiku-5-5");
    expect(modelFor("creators")).toBe("claude-opus-5-5");
    expect(modelFor()).toBe("claude-opus-5-5");
    process.env.NABLOKI_MODEL_LIGHT = "claude-sonnet-5-5";
    expect(modelFor("translate")).toBe("claude-sonnet-5-5");
  });
});

async function owner() {
  const admin = await register({ email: "owner@nabloki.test", password: "correct horse battery", name: "Owner", invite: null });
  return { admin, cookie: `${SESSION_COOKIE}=${await createSession(admin)}` };
}

describe("the monthly AI limit", () => {
  it("warns at 80%; at the limit new research waits while conversations go on", async () => {
    const { admin } = await owner();
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: admin.workspaceId! });
    await fillGaps(created.id);
    await updateWorkspace(admin.workspaceId!, { aiBudgetUsd: 10 });
    await withUsageScope(admin.workspaceId, () => recordUsage("claude-opus-5-5", { input_tokens: 2_100_000 }, "creators")); // $8.40
    await flushUsage();
    expect(await budgetState(await getWorkspace(admin.workspaceId!))).toMatchObject({ limit: 10, warn: true, over: false });
    await withUsageScope(admin.workspaceId, () => recordUsage("claude-opus-5-5", { input_tokens: 500_000 }, "creators"));
    await flushUsage();
    expect((await budgetState(await getWorkspace(admin.workspaceId!))).over).toBe(true);

    // The demo never counts against a limit; a real run does.
    await updateRun(created.id, (r) => {
      r.demo = false;
    });
    const campaignId = (await getRun(created.id))!.campaigns[0].id;
    await expect(prepareRound(created.id, { mode: "add_creators", campaignId, count: 3, criteria: "" })).rejects.toThrow("ai_budget");

    // Conversations already started keep going.
    await updateRun(created.id, (r) => {
      r.demo = true;
    });
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
    await tick(run.id);
    expect((await getRun(run.id))!.outreach!.deals[0].messages.length).toBeGreaterThan(0);
  });
});

describe("getting ready for a pilot", () => {
  it("says what's connected without ever showing a value; only the platform admin sees it", async () => {
    process.env.ANTHROPIC_API_KEY = "sk-ant-secret-value";
    const items = readiness();
    expect(items.find((i) => i.id === "ai")).toMatchObject({ ok: true, required: true });
    expect(JSON.stringify(items)).not.toContain("sk-ant-secret-value");

    const { admin, cookie } = await owner();
    const res = await readinessRoute(new Request("http://localhost/api/admin/readiness", { headers: { cookie } }));
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain("sk-ant-secret-value");

    const inv = await createInvite(admin.id, "member@firma.pl", admin.workspaceId!);
    const member = await register({ email: "member@firma.pl", password: "correct horse battery", name: "M", invite: inv.code });
    const asMember = `${SESSION_COOKIE}=${await createSession(member)}`;
    expect((await readinessRoute(new Request("http://localhost/api/admin/readiness", { headers: { cookie: asMember } }))).status).toBe(403);
    expect((await overviewRoute(new Request("http://localhost/api/admin/overview", { headers: { cookie: asMember } }))).status).toBe(403);
  });
});

describe("the pilot in numbers and the owner's panel", () => {
  it("counts replies, collaborations and decisions; reports from cards reach the panel; money shows the margin", async () => {
    const { admin, cookie } = await owner();
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: admin.workspaceId! });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, run.creators.slice(0, 2).map((c) => c.id), { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
    await updateRun(run.id, (r) => {
      const [a, b] = r.outreach!.deals;
      a.messages = [
        { id: "m1", direction: "out", kind: "first", subject: "", body: "Cześć", createdAt: "", sendAt: null, sentAt: new Date().toISOString(), status: "sent", messageId: null, error: null, edited: true },
        { id: "m2", direction: "in", kind: "inbound", subject: "", body: "Chętnie", createdAt: "", sendAt: null, sentAt: new Date().toISOString(), status: "received", messageId: null, error: null },
      ];
      a.status = "agreed";
      b.messages = [{ id: "m3", direction: "out", kind: "first", subject: "", body: "Hej", createdAt: "", sendAt: null, sentAt: new Date().toISOString(), status: "sent", messageId: null, error: null }];
      r.outreach!.events.push({ at: new Date().toISOString(), kind: "person_action", dealId: a.id, detail: "approve", by: "owner@nabloki.test" });
    });
    expect(pilotNumbers([(await getRun(run.id))!])).toMatchObject({ creatorsContacted: 2, replied: 1, agreed: 1, decisionsLast7d: 1 });

    const res = await feedbackRoute(new Request("http://localhost/api/feedback", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ runId: run.id, decisionKey: "k1", title: "Pierwszy mail", note: "Agent pomylił imię twórcy" }) }));
    expect(res.status).toBe(201);

    await updateWorkspace(admin.workspaceId!, { billing: { plan: "studio", status: "active", trialEndsAt: new Date().toISOString(), pastDueSince: null, currentPeriodEnd: null, stripeCustomerId: "c", stripeSubscriptionId: "s" } });
    await withUsageScope(admin.workspaceId, () => recordUsage("claude-opus-5-5", { input_tokens: 5_000_000 }, "creators")); // $20
    await flushUsage();
    const o = await ownerOverview();
    const row = o.workspaces.find((w) => w.id === admin.workspaceId)!;
    expect(row).toMatchObject({ plan: "studio", status: "active", problems: 1, quality: { sent: 2, editedShare: 0.5 } });
    expect(row.revenueUsd).toBeGreaterThan(300);
    expect(row.marginShare).toBeGreaterThan(0.9);
    expect(o.money.byTask.creators).toBeCloseTo(20);
    expect(o.quality.problems[0]).toMatchObject({ note: "Agent pomylił imię twórcy", by: "owner@nabloki.test" });
    expect(o.totals).toMatchObject({ companies: 1, paying: 1, contacted: 2, replied: 1 });
  });
});

describe("results that repeat aren't paid for twice", () => {
  afterEach(() => setEngineForTests(null));
  it("the same brand, link and brief analysed within two weeks is reused", async () => {
    let analyses = 0;
    setEngineForTests({ ...demoEngine, analyzeBrand: async (input, emit) => (analyses++, demoEngine.analyzeBrand(input, emit)) });
    const { admin } = await owner();
    for (let i = 0; i < 2; i++) {
      const created = await createNewRun({ url: "https://lumi.pl", brief: "Kampania jesienna", locale: "pl", workspaceId: admin.workspaceId! });
      await updateRun(created.id, (r) => {
        r.demo = false;
      });
      await fillGaps(created.id);
      expect((await getRun(created.id))!.brand?.name).toBeTruthy();
    }
    expect(analyses).toBe(1);
    // Another brief is another analysis.
    const other = await createNewRun({ url: "https://lumi.pl", brief: "Inny brief", locale: "pl", workspaceId: admin.workspaceId! });
    await updateRun(other.id, (r) => {
      r.demo = false;
    });
    await fillGaps(other.id);
    expect(analyses).toBe(2);
  });
});

