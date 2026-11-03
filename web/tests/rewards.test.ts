import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as clientsRoute } from "@/app/api/clients/route";
import { POST as conversionsRoute } from "@/app/api/conversions/route";
import { GET as linkRoute } from "@/app/r/[code]/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { ensurePortal } from "@/lib/portal";
import { PortalError, portalAction } from "@/lib/portal/actions";
import { buildReport } from "@/lib/results/policy";
import { detailsReady, freeSlots, matchSlot, rewardText, suggestedFor } from "@/lib/rewards";
import { getRun, updateRun } from "@/lib/store";
import { conversionKey, parseConversionsCsv, recordClick, recordConversion } from "@/lib/tracking";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-rew-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
  process.env.ADMIN_EMAIL = "boss@trattoria.pl";
});

const inDays = (n: number, hour: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  d.setHours(hour, 0, 0, 0);
  const pad = (x: number) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:00`;
};

describe("what the creator gets (pure)", () => {
  it("the agent's first guess follows the kind of business", () => {
    expect(suggestedFor({ businessType: "local_service" })).toEqual({ reward: "visit", goal: "signups" });
    expect(suggestedFor({ businessType: "digital" })).toEqual({ reward: "digital", goal: "signups" });
    expect(suggestedFor({ businessType: "physical_product" })).toEqual({ reward: "product", goal: "sales" });
  });

  it("a visit is ready once a free offered time is chosen; one creator per time", () => {
    const a = inDays(3, 18);
    const b = inDays(4, 19);
    const s = { reward: "visit" as const, slots: [a, b] };
    const day = new Date(a);
    expect(matchSlot(`Pasuje mi ${day.getDate()}.${day.getMonth() + 1} o 18`, s)).toBe(a);
    expect(matchSlot(`ok ${a}`, s)).toBe(a);
    expect(matchSlot("może kiedyś", s)).toBeNull();
    const deals = [{ id: "x", production: { booking: { slot: a, at: "" } } as never }];
    expect(freeSlots(s, deals, "y")).toEqual([b]);
    expect(freeSlots(s, deals, "x")).toEqual([a, b]);
    expect(detailsReady({ booking: null } as never, s)).toBe(false);
    expect(detailsReady({ address: null } as never, { reward: "cash" })).toBe(true);
    expect(rewardText({ reward: "visit", facts: { where: "ul. Długa 5" } }, { booking: { slot: a, at: "" } } as never, "", "pl")).toContain("ul. Długa 5");
  });

  it("reads pasted conversions in several formats", () => {
    expect(parseConversionsCsv("code,type,value\nabc12x,booking,120\nabc12x;install\nnot a row")).toEqual([
      { code: "abc12x", type: "booking", value: 120, id: null },
      { code: "abc12x", type: "install", value: null, id: null },
    ]);
  });
});

async function until(runId: string, pred: () => Promise<boolean>, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await tick(runId);
    const r = (await getRun(runId))!;
    // A person confirms what creators agreed to and approves agreements, as in the app.
    for (const d of r.outreach!.deals) {
      if (d.escalation?.reason === "agreement" && !d.production) await applyAction(runId, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@trattoria.pl");
      if (d.production?.task?.kind === "approve_contract") await applyAction(runId, { action: "approve_contract", dealId: d.id }, "boss@trattoria.pl");
    }
    if (await pred()) return;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timeout");
}

async function campaign(brief: string, patch: Record<string, unknown>, creators = 4) {
  const created = await createNewRun({ url: "https://example.com", brief, locale: "pl" });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  const base = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
  await startOutreach(run.id, run.creators.slice(0, creators).map((c) => c.id), { ...base, vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" }, ...patch });
  return run.id;
}

describe("a restaurant: a visit instead of a parcel", () => {
  it("the creator picks a time, nothing is shipped, the agreement names the visit and the brief carries their link", async () => {
    const slots = [inDays(5, 18), inDays(6, 19), inDays(7, 20)];
    const runId = await campaign("Restauracja w Krakowie", { slots, facts: { where: "ul. Długa 5, Kraków" } });
    const run = (await getRun(runId))!;
    expect(run.brand!.businessType).toBe("local_service");
    expect(run.outreach!.settings).toMatchObject({ reward: "visit", goal: "signups" });

    const producing = async () => (await getRun(runId))!.outreach!.deals.find((d) => d.production?.brief);
    await until(runId, async () => Boolean(await producing()), 15000);
    const deal = (await producing())!;
    const p = deal.production!;
    expect(p.shipping.status).toBe("not_needed");
    expect(slots).toContain(p.booking!.slot);
    expect(p.contract!.text).toContain("wizyta");
    expect(p.contract!.text).toContain("ul. Długa 5");
    expect(deal.messages.find((m) => m.kind === "details_request")!.body).toMatch(/termin wizyty/);
    expect(deal.tracking?.code).toMatch(/^[a-z0-9]{5,12}$/);
    expect(p.brief!.text).toContain(`/r/${deal.tracking!.code}`);
    // No "ship the product" step anywhere.
    expect(decisionsFor((await getRun(runId))!, { locale: "pl" }).some((d) => d.kind === "shipping")).toBe(false);
  }, 20000);

  it("doesn't start without times to choose from", async () => {
    await expect(campaign("Restauracja", { slots: [] })).rejects.toThrow("slots_missing");
  });

  it("in the creator's hub: only offered, free times; locked once the agreement exists", async () => {
    const slots = [inDays(5, 18), inDays(6, 19)];
    const runId = await campaign("Restauracja", { slots, autonomy: { first: "auto", followUp: "auto", reply: "approve" } }, 2);
    await updateRun(runId, (r) => {
      for (const d of r.outreach!.deals) {
        d.status = "agreed";
        d.email = `${d.id}@example.com`;
        d.messages = [];
        d.production = { stage: "details", address: null, postingDate: null, contract: null, shipping: { status: "not_needed", orderRef: null }, discount: null, brief: null, draftDueAt: null, publishDueAt: null, remindersSent: 0, reviews: [], publishedUrl: null, task: null };
      }
      r.outreach!.paused = true;
    });
    const [a, b] = (await getRun(runId))!.outreach!.deals;
    const rec = async (dealId: string) => ensurePortal((await getRun(runId))!, dealId);

    await expect(portalAction(await rec(a.id), { type: "book", slot: inDays(9, 9) })).rejects.toThrow(PortalError);
    await portalAction(await rec(a.id), { type: "book", slot: slots[0] });
    expect((await getRun(runId))!.outreach!.deals[0].production!.booking!.slot).toBe(slots[0]);
    // Somebody else's time is taken.
    await expect(portalAction(await rec(b.id), { type: "book", slot: slots[0] })).rejects.toThrow("slot_taken");
    await portalAction(await rec(b.id), { type: "book", slot: slots[1] });
    // Once the agreement is drafted, the time is part of it.
    await updateRun(runId, (r) => {
      r.outreach!.deals[1].production!.contract = { text: "x", status: "draft" };
    });
    await expect(portalAction(await rec(b.id), { type: "book", slot: slots[1] })).rejects.toThrow("booking_locked");
  });
});

describe("an app: digital access and sign-ups from links", () => {
  it("each creator gets a different access code with the brief", async () => {
    const runId = await campaign("Aplikacja fitness", { accessCodes: ["FIT-AAA", "FIT-BBB", "FIT-CCC", "FIT-DDD", "FIT-EEE", "FIT-FFF"] }, 6);
    expect((await getRun(runId))!.outreach!.settings.reward).toBe("digital");
    const briefed = async () => (await getRun(runId))!.outreach!.deals.filter((d) => d.production?.brief);
    await until(runId, async () => (await briefed()).length >= 1, 15000);
    const deals = (await getRun(runId))!.outreach!.deals.filter((d) => d.production);
    const codes = deals.map((d) => d.production!.access?.code);
    expect(new Set(codes).size).toBe(codes.length);
    const withBrief = (await briefed())[0];
    expect(withBrief.production!.brief!.text).toContain(withBrief.production!.access!.code);
    expect(withBrief.production!.shipping.status).toBe("not_needed");
  }, 20000);

  it("clicks and conversions count per creator; the report is measured on sign-ups", async () => {
    const owner = await register({ email: "boss@trattoria.pl", password: "correct horse battery", name: "Boss", invite: null });
    const created = await createNewRun({ url: "https://fitly.example.com", brief: "Aplikacja", locale: "pl", workspaceId: owner.workspaceId! });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, run.creators.slice(0, 1).map((c) => c.id), { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), landingUrl: "https://fitly.example.com/start" });
    const { ensureTracking } = await import("@/lib/tracking");
    const deal = (await getRun(run.id))!.outreach!.deals[0];
    const code = await ensureTracking((await getRun(run.id))!, deal);

    const res = await linkRoute(new Request(`http://localhost/r/${code}`), { params: Promise.resolve({ code }) });
    expect(res.status).toBe(302);
    const to = new URL(res.headers.get("location")!);
    expect(to.origin + to.pathname).toBe("https://fitly.example.com/start");
    expect(to.searchParams.get("utm_source")).toBe("nabloki");
    expect(to.searchParams.get("nbk")).toBe(code);
    expect(await recordClick("nosuch1")).toBeNull();

    const key = await conversionKey(owner.workspaceId!);
    const post = (auth: string, body: unknown) => conversionsRoute(new Request("http://localhost/api/conversions", { method: "POST", headers: { authorization: `Bearer ${auth}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    expect((await post("wrong.key", { ref: code })).status).toBe(401);
    expect((await post(key, { ref: code, type: "signup", id: "u1" })).status).toBe(200);
    expect(await (await post(key, { ref: code, type: "signup", id: "u1" })).json()).toMatchObject({ duplicate: true });
    expect((await post(key, { ref: "zzzzz9" })).status).toBe(404);
    // A code from another workspace doesn't count here.
    expect(await recordConversion({ workspaceId: "other", code, type: "signup" })).toBe("unknown");

    await updateRun(run.id, (r) => {
      const d = r.outreach!.deals[0];
      d.agreedRate = { amount: 500, currency: "PLN" } as never;
      d.production = { results: { publishedAt: "", snapshots: [{ source: "creator", views: 10000 }], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "paid", amount: 500, currency: "PLN" }, rating: null, nextOfferDrafted: false }, reviews: [] } as never;
    });
    const report = buildReport((await getRun(run.id))!);
    expect(report.goal).toBe("signups");
    expect(report.totals).toMatchObject({ clicks: 1, conversions: 1, costPerConversion: 500 });
  });
});

describe("a business without a website", () => {
  it("starts from a description (or a profile link); neither is refused", async () => {
    const owner = await register({ email: "boss@trattoria.pl", password: "correct horse battery", name: "Boss", invite: null });
    const cookie = `${SESSION_COOKIE}=${await createSession(owner)}`;
    const post = (body: unknown) => clientsRoute(new Request("http://localhost/api/clients", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
    expect((await post({ name: "Salon Ani", url: "", brief: "Salon fryzjerski w Gdyni, strzyżenie i koloryzacja dla kobiet 25-45." })).status).toBe(201);
    expect((await post({ name: "Sklep Oli", url: "instagram.com/sklep.oli" })).status).toBe(201);
    expect((await post({ name: "Nic", url: "", brief: "krótko" })).status).toBe(400);
  });
});
