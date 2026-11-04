import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { decide, flushJevStats, jevMode, jevStats, setJevForTests, updateJevStats, type JevAnswer } from "@/lib/agent/jev";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { flushUsage, usageFor, withUsageScope } from "@/lib/agent/usage";
import { register } from "@/lib/auth";
import { demoOutreachEngine, type OutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";
import { setMailerForTests, setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import { sieveReply } from "@/lib/outreach/sieve";
import { getRun, updateRun } from "@/lib/store";

// A stand-in for the TypeSafe API.
let server: Server;
const calls: { auth: string | undefined; body: Record<string, unknown> }[] = [];
let reply: () => { status: number; body: unknown } = () => ({ status: 500, body: {} });

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      calls.push({ auth: req.headers.authorization, body: JSON.parse(raw || "{}") });
      const r = reply();
      res.statusCode = r.status;
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(r.body));
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
});
afterAll(() => server.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-jev-"));
  process.env.JEV_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1/systemone`;
  process.env.JEV_RETRY_MS = "1";
  process.env.TYPESAFE_API_KEY = "jev-test-key";
  delete process.env.AI_GATEWAY_API_KEY;
  delete process.env.NABLOKI_JEV;
  calls.length = 0;
});
afterEach(() => {
  setJevForTests(null);
  setOutreachEngineForTests(null);
  setMailerForTests(null);
});

const choice = (cls: string, p: number): Record<string, JevAnswer> => ({ kind: { type: "choice", choice: cls, probabilities: { [cls]: p }, confidence: p } });

describe("Jev client", () => {
  it("sends the key, the model and the questions; reads the answers and counts the cost for the company", async () => {
    reply = () => ({ status: 200, body: { model: "jev-1.13.0", answers: { urgent: { type: "noul", noul: 0.97 } }, usage: { input_tokens: 1_000_000, output_tokens: 3 } } });
    const out = await withUsageScope("ws-1", () => decide({ state: "Pilne!", questions: { urgent: { type: "noul", instructions: "Is it urgent?" } }, task: "outreach" }));
    expect(out).toEqual({ urgent: { type: "noul", noul: 0.97 } });
    expect(calls[0].auth).toBe("Bearer jev-test-key");
    expect(calls[0].body).toMatchObject({ model: "jev-latest", state: "Pilne!", questions: { urgent: { type: "noul" } } });
    await flushUsage();
    const u = await usageFor("ws-1");
    expect(u.byModel["typesafe-jev"]).toBeCloseTo(0.042, 5);
  });

  it("retries an overloaded service, and gives no answer (falls back to Claude) on errors or odd answers", async () => {
    let n = 0;
    reply = () => (++n < 2 ? { status: 529, body: {} } : { status: 200, body: { answers: { q: { type: "noul", noul: 0.2 } } } });
    expect(await decide({ state: "x", questions: { q: { type: "noul", instructions: "?" } } })).toEqual({ q: { type: "noul", noul: 0.2 } });
    expect(n).toBe(2);

    reply = () => ({ status: 401, body: { error: "bad key" } });
    expect(await decide({ state: "x", questions: { q: { type: "noul", instructions: "?" } } })).toBeNull();
    reply = () => ({ status: 200, body: { answers: { q: { type: "noul", noul: "very" } } } });
    expect(await decide({ state: "x", questions: { q: { type: "noul", instructions: "?" } } })).toBeNull();
    reply = () => ({ status: 503, body: {} });
    expect(await decide({ state: "x", questions: { q: { type: "noul", instructions: "?" } } })).toBeNull();
  });

  it("is off without a key, in trial mode with one, and only decides when turned on", async () => {
    delete process.env.TYPESAFE_API_KEY;
    expect(jevMode()).toBe("off");
    expect(await decide({ state: "x", questions: {} })).toBeNull();
    process.env.AI_GATEWAY_API_KEY = "gw";
    expect(jevMode()).toBe("shadow");
    process.env.NABLOKI_JEV = "on";
    expect(jevMode()).toBe("on");
    process.env.NABLOKI_JEV = "off";
    expect(jevMode()).toBe("off");

    // On Vercel: the project's token, but only when Jev was asked for.
    delete process.env.AI_GATEWAY_API_KEY;
    process.env.VERCEL_OIDC_TOKEN = "oidc";
    delete process.env.NABLOKI_JEV;
    expect(jevMode()).toBe("off");
    process.env.NABLOKI_JEV = "shadow";
    expect(jevMode()).toBe("shadow");
    delete process.env.VERCEL_OIDC_TOKEN;
  });
});

describe("the reply sieve", () => {
  const trust = (cls: string, total = 40, agree = 40) =>
    updateJevStats((s) => {
      s.replies[cls] = { total, agree };
    });

  it("settles a simple reply only when on, sure, trusted, and with no money or question in it", async () => {
    setJevForTests(async () => choice("out_of_office", 0.97));
    const ooo = "Jestem na urlopie do 20 listopada.";
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(false); // trial mode
    process.env.NABLOKI_JEV = "on";
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(false); // not trusted yet
    await trust("out_of_office", 40, 37); // 92%: not enough
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(false);
    await trust("out_of_office");
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(true);
    expect((await sieveReply(ooo, { demo: true })).settle).toBe(false);
    expect((await sieveReply("Jestem na urlopie, ale za 2000 zł chętnie potem.", { demo: false })).settle).toBe(false);
    expect((await sieveReply("Wracam 20-go. Czy to pilne?", { demo: false })).settle).toBe(false);

    setJevForTests(async () => choice("out_of_office", 0.7));
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(false);
    setJevForTests(async () => choice("rate_proposal", 0.99));
    await trust("rate_proposal");
    expect((await sieveReply(ooo, { demo: false })).settle).toBe(false); // never the kinds that need judgement
  });

  it("still sends every tenth reply it could settle to Claude, to keep measuring", async () => {
    process.env.NABLOKI_JEV = "on";
    setJevForTests(async () => choice("declined", 0.99));
    await trust("declined");
    const settled = [];
    for (let i = 0; i < 10; i++) settled.push((await sieveReply("Dziękuję, ale nie skorzystam.", { demo: false })).settle);
    expect(settled.filter((x) => !x)).toHaveLength(1);
    expect(settled[9]).toBe(false);
  });
});

describe("Jev in the agent's work", () => {
  async function conversation() {
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    process.env.ADMIN_EMAIL = "boss@agency.pl";
    process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
    await fillGaps(created.id);
    const run = (await getRun(created.id))!;
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "approve", followUp: "approve", reply: "approve" } });
    await tick(run.id);
    // The first email went out; from here on it's the real mail path (with stand-ins).
    await updateRun(run.id, (r) => {
      r.demo = false;
      const d = r.outreach!.deals[0];
      d.status = "contacted";
      d.messages.forEach((m) => m.status === "awaiting_approval" && (m.status = "sent"));
    });
    let claudeCalls = 0;
    const engine: OutreachEngine = {
      ...demoOutreachEngine,
      analyzeReply: (ctx) => {
        claudeCalls++;
        return demoOutreachEngine.analyzeReply(ctx);
      },
    };
    setOutreachEngineForTests(engine);
    let inbox: { from: string; text: string }[] = [];
    const sent: string[] = [];
    setMailerForTests({
      send: async (m: { text?: string }) => {
        sent.push(m.text ?? "");
        return { messageId: `<s-${Math.random()}@x>` };
      },
      fetch: async () => inbox.splice(0).map((m, i) => ({ ...m, subject: "Re: Współpraca", messageId: `<in-${Date.now()}-${i}@x>`, inReplyTo: null, references: [], date: new Date().toISOString() })),
    } as never);
    const deal = async () => (await getRun(run.id))!.outreach!.deals[0];
    const say = async (text: string) => {
      inbox = [{ from: (await deal()).email!, text }];
      await tick(run.id);
    };
    return { runId: run.id, deal, say, claude: () => claudeCalls, sent };
  }

  it("trial mode: Claude reads every reply and Jev's agreement is recorded", async () => {
    setJevForTests(async () => choice("out_of_office", 0.95));
    const c = await conversation();
    await c.say("Automatyczna odpowiedź: jestem poza biurem do poniedziałku.");
    await flushJevStats();
    expect(c.claude()).toBe(1);
    const stats = await jevStats();
    expect(stats.replies.out_of_office.total).toBe(1);
    expect(stats.settled).toBe(0);
  });

  it("when on and trusted: a holiday reply is settled without Claude, the same way Claude would", async () => {
    process.env.NABLOKI_JEV = "on";
    await updateJevStats((s) => {
      s.replies.out_of_office = { total: 50, agree: 49 };
      s.replies.opt_out = { total: 50, agree: 50 };
    });
    setJevForTests(async () => choice("out_of_office", 0.97));
    const c = await conversation();
    await c.say("Jestem na urlopie do 20 listopada.");
    expect(c.claude()).toBe(0);
    expect(await c.deal()).toMatchObject({ status: "contacted", lastClassification: "out_of_office" });

    // Unsure: Claude reads it as before.
    setJevForTests(async () => choice("out_of_office", 0.6));
    await c.say("Hej, może później wrócę do tematu.");
    expect(c.claude()).toBe(1);

    // Unsubscribe: stops for good.
    setJevForTests(async () => choice("opt_out", 0.98));
    await c.say("Proszę mnie usunąć z listy, nie piszcie więcej.");
    expect((await c.deal()).status).toBe("opted_out");
  });

  it("Jev unreachable: nothing changes, Claude reads the reply", async () => {
    process.env.NABLOKI_JEV = "on";
    setJevForTests(async () => null);
    const c = await conversation();
    await c.say("Jestem na urlopie.");
    expect(c.claude()).toBe(1);
  });

  it("the second check can hold an email for a person, but a person's approval goes out", async () => {
    process.env.NABLOKI_JEV = "on";
    setJevForTests(async (input) => ("beyond" in input.questions ? { beyond: { type: "noul", noul: 0.8 }, tone: { type: "noul", noul: 0.1 } } : null));
    const c = await conversation();
    const schedule = (approvedBy: string | null) =>
      updateRun(c.runId, (r) => {
        const d = r.outreach!.deals[0];
        d.messages.push({ ...d.messages[0], id: `m-${approvedBy ?? "agent"}`, kind: "reply", status: "scheduled", sendAt: new Date(Date.now() - 1000).toISOString(), sentAt: null, messageId: null, approvedBy, heldFor: undefined });
      });
    await schedule(null);
    await tick(c.runId);
    const held = (await c.deal()).messages.find((m) => m.id === "m-agent")!;
    expect(held.status).toBe("awaiting_approval");
    expect(held.heldFor?.[0]).toContain("Druga kontrola ma wątpliwości");

    await schedule("boss@agency.pl");
    await tick(c.runId);
    expect((await c.deal()).messages.find((m) => m.id === "m-boss@agency.pl")!.status).toBe("sent");

    // In trial mode it only counts, never holds.
    process.env.NABLOKI_JEV = "shadow";
    await updateRun(c.runId, (r) => {
      r.outreach!.deals[0].messages = r.outreach!.deals[0].messages.filter((m) => m.id !== "m-agent");
    });
    await schedule(null);
    await tick(c.runId);
    expect((await c.deal()).messages.find((m) => m.id === "m-agent")!.status).toBe("sent");
    await flushJevStats();
    expect((await jevStats()).guard.flagged).toBe(2);
  });
});
