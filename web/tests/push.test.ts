import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as actRoute } from "@/app/api/push/act/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { register } from "@/lib/auth";
import { decisionsFor } from "@/lib/decisions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { actOnPushToken, decisionToken, pushDecisions, savePushSubscription, setPushSenderForTests } from "@/lib/push";
import { getRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-push-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
  // Two separate companies (each first account opens its own workspace).
  process.env.ADMIN_EMAIL = "boss@firma.pl,x@inna.pl";
});
afterEach(() => setPushSenderForTests(null));

const sub = (n: string) => ({ endpoint: `https://push.example.com/${n}`, keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM", auth: "tBHItJI5svbpez7KI4CCXg" } });

async function waiting() {
  const boss = await register({ email: "boss@firma.pl", password: "correct horse battery", name: "Boss", invite: null });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, [run.creators[0].id], defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
  await tick(run.id);
  return { boss, run: (await getRun(run.id))! };
}

describe("decisions on the phone", () => {
  it("each waiting email arrives with Approve / Don't send; the button works once, only for the team", async () => {
    const { boss, run } = await waiting();
    await savePushSubscription(boss, sub("a"));
    const sent: { endpoint: string; payload: Record<string, unknown> }[] = [];
    setPushSenderForTests(async (s, payload) => {
      sent.push({ endpoint: s.endpoint, payload: JSON.parse(payload) });
      return { statusCode: 201 };
    });
    const first = decisionsFor(run, { locale: "pl" }).find((d) => d.kind === "message")!;
    expect(await pushDecisions(boss.workspaceId, "pl", [first])).toBe(1);
    const p = sent[0].payload as { title: string; url: string; actions: { action: string; title: string; token: string }[] };
    expect(p.title).toMatch(/Pierwszy mail/);
    expect(p.url).toContain(`/pl/app/${run.id}`);
    expect(p.actions.map((a) => a.action)).toEqual(["approve", "cancel"]);

    // A forged or altered token does nothing.
    expect((await actOnPushToken(p.actions[0].token.slice(0, -3) + "abc")).result).toBe("refused");
    // Someone outside the company can't use a token made for them on this campaign.
    const stranger = await register({ email: "x@inna.pl", password: "correct horse battery", name: "X", invite: null });
    expect(stranger.workspaceId).not.toBe(boss.workspaceId);
    expect((await actOnPushToken(decisionToken(stranger.email, run.id, first.key, "approve"))).result).toBe("refused");
    // An old token has expired.
    expect((await actOnPushToken(decisionToken(boss.email, run.id, first.key, "approve", Date.now() - 49 * 3600_000))).result).toBe("stale");

    const res = await actRoute(new Request("http://localhost/api/push/act", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: p.actions[0].token }) }));
    expect(await res.json()).toMatchObject({ result: "decided", label: expect.any(String) });
    const message = (await getRun(run.id))!.outreach!.deals[0].messages.find((m) => m.direction === "out")!;
    expect(message.status).not.toBe("awaiting_approval");
    // The same button again: already handled.
    expect((await actOnPushToken(p.actions[0].token)).result).toBe("stale");
  });

  it("a phone that unsubscribed is dropped", async () => {
    const { boss, run } = await waiting();
    await savePushSubscription(boss, sub("gone"));
    let calls = 0;
    setPushSenderForTests(async () => {
      calls++;
      throw Object.assign(new Error("gone"), { statusCode: 410 });
    });
    const d = decisionsFor(run, { locale: "pl" });
    expect(await pushDecisions(boss.workspaceId, "pl", d)).toBe(0);
    expect(await pushDecisions(boss.workspaceId, "pl", d)).toBe(0);
    expect(calls).toBe(1);
  });
});
