import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PATCH as workspaceRoute } from "@/app/api/workspaces/current/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { spendNeedsApproval, stillWaitingFor } from "@/lib/approvals";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { accessForWorkspace } from "@/lib/billing";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";
import { createWorkspace, getWorkspace, updateWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-appr-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "150";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
  process.env.ADMIN_EMAIL = "boss@firma.pl";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
});
afterEach(() => {
  delete process.env.STRIPE_SECRET_KEY;
});

describe("who else has to approve (pure)", () => {
  it("terms above the amount need the manager; the designated person's click is enough", () => {
    const s = { approvals: { spend: { above: 1000, currency: "PLN", by: "szef@firma.pl" } } };
    expect(spendNeedsApproval(s, { proposedRate: { amount: 1500, currency: "PLN" }, agreedRate: null })).toBe(true);
    expect(spendNeedsApproval(s, { proposedRate: { amount: 900, currency: "PLN" }, agreedRate: null })).toBe(false);
    expect(spendNeedsApproval(s, { proposedRate: { amount: 300, currency: "EUR" }, agreedRate: null })).toBe(true);
    expect(stillWaitingFor("prawnik@firma.pl", [{ by: "boss@firma.pl", at: "" }])).toBe("prawnik@firma.pl");
    expect(stillWaitingFor("prawnik@firma.pl", [], "Prawnik@firma.pl")).toBeNull();
    expect(stillWaitingFor(null, [])).toBeNull();
  });
});

async function team() {
  const boss = await register({ email: "boss@firma.pl", password: "correct horse battery", name: "Boss", invite: null });
  const inv = await createInvite(boss.id, "prawnik@firma.pl", boss.workspaceId!);
  const lawyer = await register({ email: "prawnik@firma.pl", password: "correct horse battery", name: "Prawniczka", invite: inv.code });
  return { boss, lawyer, workspaceId: boss.workspaceId! };
}

describe("approvals in the team", () => {
  it("only members can be named; the rules reach every campaign at once", async () => {
    const { boss, workspaceId } = await team();
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), approvals: { contract: "hacker@evil.com" } });
    // Nobody can set approvals through the campaign itself: they come from the company.
    expect((await getRun(run.id))!.outreach!.settings.approvals).toBeUndefined();

    const cookie = `${SESSION_COOKIE}=${await createSession(boss)}`;
    const patch = (approvals: unknown) => workspaceRoute(new Request("http://localhost/api/workspaces/current", { method: "PATCH", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ approvals }) }));
    expect((await patch({ contract: "obcy@inna.pl", spend: null })).status).toBe(400);
    expect((await patch({ contract: "prawnik@firma.pl", spend: { above: 1000, currency: "PLN", by: "boss@firma.pl" } })).status).toBe(200);
    expect((await getWorkspace(workspaceId))!.approvals?.contract).toBe("prawnik@firma.pl");
    expect((await getRun(run.id))!.outreach!.settings.approvals).toMatchObject({ contract: "prawnik@firma.pl", spend: { above: 1000 } });
  });

  it("an agreement waits for the legal team: the first click is recorded, the lawyer's click sends it", async () => {
    const { workspaceId } = await team();
    await updateWorkspace(workspaceId, { approvals: { contract: "prawnik@firma.pl", spend: null } });
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, run.creators.slice(0, 4).map((c) => c.id), { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
    const drafted = async () => (await getRun(run.id))!.outreach!.deals.find((d) => d.production?.task?.kind === "approve_contract");
    const end = Date.now() + 15000;
    while (!(await drafted()) && Date.now() < end) {
      await tick(run.id);
      for (const d of (await getRun(run.id))!.outreach!.deals) if (d.escalation?.reason === "agreement" && !d.production) await applyAction(run.id, { action: "resolve", dealId: d.id, decision: "send", agreed: true }, "boss@firma.pl");
      await new Promise((r) => setTimeout(r, 25));
    }
    const deal = (await drafted())!;

    await applyAction(run.id, { action: "approve_contract", dealId: deal.id }, "boss@firma.pl");
    let d = (await getRun(run.id))!.outreach!.deals.find((x) => x.id === deal.id)!;
    expect(d.production!.contract!.status).toBe("draft");
    expect(d.production!.contract!.approvals).toEqual([{ by: "boss@firma.pl", at: expect.any(String) }]);
    const card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((x) => x.kind === "contract" && x.dealId === deal.id)!;
    expect(card.facts.find((f) => f.label === "Zgody")!.value).toBe("✓ boss@firma.pl · czeka: prawnik@firma.pl (dział prawny / prawnik)");
    expect(card.flags.join(" ")).toContain("Potrzebna też zgoda: prawnik@firma.pl");
    expect(card.batch).toBeNull();
    expect(card.options[0].effects[0]).toContain("Jeśli nie jesteś prawnik@firma.pl");

    await applyAction(run.id, { action: "approve_contract", dealId: deal.id }, "prawnik@firma.pl");
    d = (await getRun(run.id))!.outreach!.deals.find((x) => x.id === deal.id)!;
    expect(d.production!.contract!.status).toBe("sent");
    expect(d.messages.some((m) => m.kind === "contract")).toBe(true);
  }, 20000);

  it("terms above the amount wait for the manager", async () => {
    const { workspaceId } = await team();
    await updateWorkspace(workspaceId, { approvals: { contract: null, spend: { above: 1000, currency: "PLN", by: "prawnik@firma.pl" } } });
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
    await updateRun(run.id, (r) => {
      r.outreach!.paused = true;
      const x = r.outreach!.deals[0];
      x.email = "ola@example.com";
      x.status = "needs_you";
      x.proposedRate = { amount: 2500, currency: "PLN" };
      x.escalation = { reason: "agreement", summary: "Ola przyjmuje 2500 zł", recommendation: "", suggestedReply: "Super, potwierdzamy!" };
    });
    const dealId = (await getRun(run.id))!.outreach!.deals[0].id;
    await applyAction(run.id, { action: "resolve", dealId, decision: "send", agreed: true }, "boss@firma.pl");
    let d = (await getRun(run.id))!.outreach!.deals[0];
    expect(d.status).toBe("needs_you");
    expect(d.termsApprovals).toHaveLength(1);
    expect(d.messages.some((m) => m.kind === "reply")).toBe(false);
    const card = decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((x) => x.dealId === dealId)!;
    expect(card.facts.find((f) => f.label === "Zgody")?.warn).toBe(true);

    await applyAction(run.id, { action: "resolve", dealId, decision: "send", agreed: true }, "prawnik@firma.pl");
    d = (await getRun(run.id))!.outreach!.deals[0];
    expect(d.messages.some((m) => m.kind === "reply")).toBe(true);
    expect(d.status).toBe("agreed");
  });
});

describe("several brands in one company account", () => {
  it("one brand on the Brand plan and its trial; a larger plan allows more", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    const ws = await createWorkspace("Grupa Lumi", { kind: "brand" });
    await updateWorkspace(ws.id, { billing: { plan: "trial", status: "trialing", trialEndsAt: new Date(Date.now() + 864e5).toISOString(), pastDueSince: null, currentPeriodEnd: null, stripeCustomerId: null, stripeSubscriptionId: null } });
    expect((await accessForWorkspace(ws.id)).clientLimit).toBe(1);
    await updateWorkspace(ws.id, { billing: { plan: "brand", status: "active", trialEndsAt: new Date().toISOString(), pastDueSince: null, currentPeriodEnd: null, stripeCustomerId: "c", stripeSubscriptionId: "s" } });
    expect((await accessForWorkspace(ws.id)).clientLimit).toBe(1);
    await updateWorkspace(ws.id, { billing: { plan: "agency", status: "active", trialEndsAt: new Date().toISOString(), pastDueSince: null, currentPeriodEnd: null, stripeCustomerId: "c", stripeSubscriptionId: "s" } });
    expect((await accessForWorkspace(ws.id)).clientLimit).toBe(20);
  });
});
