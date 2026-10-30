import { createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as checkoutRoute } from "@/app/api/billing/checkout/route";
import { POST as webhookRoute } from "@/app/api/billing/webhook/route";
import { POST as clientsRoute } from "@/app/api/clients/route";
import { POST as runsRoute } from "@/app/api/runs/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { accessFor, newBilling, type Billing } from "@/lib/billing";
import { verifyWebhook } from "@/lib/billing/stripe";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { getRun } from "@/lib/store";
import { createClient, getWorkspace, updateWorkspace } from "@/lib/workspace";

const DAY = 86_400_000;

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-billing-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  process.env.STRIPE_SECRET_KEY = "sk_test_x";
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  process.env.STRIPE_PRICE_STUDIO = "price_studio";
  process.env.STRIPE_PRICE_AGENCY = "price_agency";
});
afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
});

async function owner() {
  const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
  return { boss, cookie: `${SESSION_COOKIE}=${await createSession(boss)}` };
}
const setBilling = async (wsId: string, patch: Partial<Billing>) => updateWorkspace(wsId, { billing: { ...newBilling(), ...patch } });

describe("plans and access", () => {
  it("trial, grace period, then read-only; no limits without Stripe", () => {
    const now = Date.parse("2026-11-01T00:00:00Z");
    const trial = (endsInDays: number): Billing => ({ ...newBilling(now), trialEndsAt: new Date(now + endsInDays * DAY).toISOString() });
    expect(accessFor(trial(10), now)).toMatchObject({ readOnly: false, reason: "trial", daysLeft: 10, clientLimit: 20 });
    expect(accessFor(trial(-3), now)).toMatchObject({ readOnly: false, reason: "trial_ended", daysLeft: 4 });
    expect(accessFor(trial(-8), now)).toMatchObject({ readOnly: true, reason: "trial_ended" });
    expect(accessFor({ ...trial(-30), status: "active", plan: "studio" }, now)).toMatchObject({ readOnly: false, clientLimit: 5, reason: null });
    expect(accessFor({ ...trial(-30), status: "past_due", plan: "studio", pastDueSince: new Date(now - 2 * DAY).toISOString() }, now)).toMatchObject({ readOnly: false, daysLeft: 5 });
    expect(accessFor({ ...trial(-30), status: "canceled", plan: "studio" }, now).readOnly).toBe(true);
    delete process.env.STRIPE_SECRET_KEY;
    expect(accessFor(trial(-30), now)).toMatchObject({ enabled: false, readOnly: false, clientLimit: Infinity });
  });

  it("limits clients by plan and blocks new work when read-only", async () => {
    const { boss, cookie } = await owner();
    const ws = boss.workspaceId!;
    await setBilling(ws, { plan: "studio", status: "active" });
    for (let i = 0; i < 5; i++) await createClient({ workspaceId: ws, name: `K${i}`, url: `https://k${i}.pl` });
    const add = (name: string) => clientsRoute(new Request("http://localhost/api/clients", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name, url: "lumi.pl" }) }));
    const res = await add("Szósty");
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "plan_limit", limit: 5 });
    await setBilling(ws, { plan: "agency", status: "active" });
    expect((await add("Szósty")).status).toBe(201);

    // A campaign that was running keeps its data but can't start outreach or new campaigns.
    const run = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws });
    await fillGaps(run.id);
    await setBilling(ws, { plan: "agency", status: "canceled" });
    const newRun = await runsRoute(new Request("http://localhost/api/runs", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ url: "lumi.pl", brief: "" }) }));
    expect(newRun.status).toBe(402);
    const r = (await getRun(run.id))!;
    await expect(startOutreach(r.id, [r.creators[0].id], defaultSettings({ brand: r.brand!, currency: "PLN", locale: "pl" }))).rejects.toThrow("read_only");
  });
});

describe("Stripe webhooks", () => {
  const sign = (payload: string, t = Math.floor(Date.now() / 1000), secret = "whsec_test") => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex")}`;
  const send = (payload: string, sig: string | null) =>
    webhookRoute(new Request("http://localhost/api/billing/webhook", { method: "POST", headers: sig ? { "stripe-signature": sig } : {}, body: payload }));

  it("accepts only correctly signed, fresh events", () => {
    const payload = '{"id":"evt_1"}';
    expect(verifyWebhook(payload, sign(payload), "whsec_test")).toBe(true);
    expect(verifyWebhook(payload, sign(payload, undefined, "wrong"), "whsec_test")).toBe(false);
    expect(verifyWebhook(payload, sign(payload, Math.floor(Date.now() / 1000) - 3600), "whsec_test")).toBe(false);
    expect(verifyWebhook(`${payload} `, sign(payload), "whsec_test")).toBe(false);
  });

  it("subscriptions and failed payments update the agency's plan", async () => {
    const { boss } = await owner();
    const ws = boss.workspaceId!;
    const event = (type: string, object: object) => JSON.stringify({ id: `evt_${type}`, type, data: { object } });

    let payload = event("customer.subscription.updated", { id: "sub_1", customer: "cus_1", status: "active", metadata: { workspaceId: ws }, items: { data: [{ price: { id: "price_studio" }, current_period_end: 1800000000 }] } });
    expect((await send(payload, null)).status).toBe(400);
    expect((await send(payload, sign(payload))).status).toBe(200);
    let billing = (await getWorkspace(ws))!.billing!;
    expect(billing).toMatchObject({ plan: "studio", status: "active", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" });

    payload = event("invoice.payment_failed", { customer: "cus_1" });
    await send(payload, sign(payload));
    billing = (await getWorkspace(ws))!.billing!;
    expect(billing.status).toBe("past_due");
    expect(billing.pastDueSince).toBeTruthy();

    payload = event("invoice.paid", { customer: "cus_1" });
    await send(payload, sign(payload));
    expect((await getWorkspace(ws))!.billing!).toMatchObject({ status: "active", pastDueSince: null });
  });
});

describe("Checkout against a local Stripe", () => {
  let server: Server;
  const calls: { path: string; body: URLSearchParams; auth?: string }[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        calls.push({ path: req.url!, body: new URLSearchParams(body), auth: req.headers.authorization });
        res.setHeader("Content-Type", "application/json");
        res.end(JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.test/cs_1" }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.STRIPE_API_BASE = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.close();
    delete process.env.STRIPE_API_BASE;
  });

  it("creates a subscription session tied to the agency, charging after the trial", async () => {
    const { cookie, boss } = await owner();
    const res = await checkoutRoute(new Request("http://localhost/api/billing/checkout", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ plan: "studio", interval: "month" }) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: "https://checkout.stripe.test/cs_1" });
    const call = calls.at(-1)!;
    expect(call.path).toBe("/v1/checkout/sessions");
    expect(call.auth).toBe("Bearer sk_test_x");
    expect(call.body.get("line_items[0][price]")).toBe("price_studio");
    expect(call.body.get("subscription_data[metadata][workspaceId]")).toBe(boss.workspaceId);
    expect(Number(call.body.get("subscription_data[trial_end]"))).toBeGreaterThan(Date.now() / 1000 + 10 * 86400);

    const missing = await checkoutRoute(new Request("http://localhost/api/billing/checkout", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ plan: "network", interval: "year" }) }));
    expect(missing.status).toBe(409);
  });
});
