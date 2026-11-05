import { createHmac } from "node:crypto";
import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { GET as integrationsGet } from "@/app/api/integrations/route";
import { GET as slackCallback } from "@/app/api/integrations/slack/callback/route";
import { GET as slackStart } from "@/app/api/integrations/slack/start/route";
import { POST as interactions } from "@/app/api/slack/interactions/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { verifySlackRequest } from "@/lib/integrations/slack";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun } from "@/lib/store";
import { decisionDigests } from "@/lib/decisions/digest";

const pw = "correct horse battery";
const SECRET = "slack-signing-secret";

// A stand-in for Slack: the Web API, the channel's webhook and the response_url.
let server: Server;
let base = "";
const posts: { path: string; body: Record<string, unknown> }[] = [];
const people: Record<string, string> = { U_KASIA: "kasia@agency.pl", U_STRANGER: "someone@else.pl" };

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      res.setHeader("Content-Type", "application/json");
      if (req.url === "/api/oauth.v2.access") {
        const form = new URLSearchParams(raw);
        if (form.get("code") !== "good-code" || form.get("client_secret") !== "slack-client-secret") return res.end(JSON.stringify({ ok: false, error: "invalid_code" }));
        return res.end(JSON.stringify({ ok: true, access_token: "xoxb-secret-bot-token", team: { id: "T1", name: "Fala" }, incoming_webhook: { url: `${base}/hook`, channel: "#nabloki", channel_id: "C1" } }));
      }
      if (req.url === "/api/users.info") {
        if (req.headers.authorization !== "Bearer xoxb-secret-bot-token") return res.end(JSON.stringify({ ok: false, error: "invalid_auth" }));
        const email = people[new URLSearchParams(raw).get("user") ?? ""];
        return res.end(JSON.stringify(email ? { ok: true, user: { profile: { email } } } : { ok: false, error: "user_not_found" }));
      }
      posts.push({ path: req.url!, body: raw ? JSON.parse(raw) : {} });
      res.end("ok");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => server.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-slack-"));
  Object.assign(process.env, {
    NABLOKI_DEMO: "1",
    NABLOKI_DEMO_DELAY_MS: "0",
    NABLOKI_DEMO_DAY_MS: "600000",
    NABLOKI_DEMO_HOUR_MS: "1000",
    ADMIN_EMAIL: "boss@agency.pl",
    NABLOKI_SECRET_KEY: "test-secret-key-0123456789",
    SLACK_CLIENT_ID: "123.456",
    SLACK_CLIENT_SECRET: "slack-client-secret",
    SLACK_SIGNING_SECRET: SECRET,
    SLACK_API_BASE: `${base}/api`,
  });
  posts.length = 0;
});

async function agency() {
  const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
  await register({ email: "kasia@agency.pl", password: pw, name: "Kasia", invite: (await createInvite(boss.email, null, boss.workspaceId!)).code });
  return { boss, cookie: `${SESSION_COOKIE}=${await createSession(boss)}` };
}

async function install(cookie: string) {
  const start = await slackStart(new Request("http://localhost/api/integrations/slack/start?locale=pl", { headers: { cookie } }));
  expect(start.status).toBe(302);
  const authorize = new URL(start.headers.get("location")!);
  expect(authorize.host).toBe("slack.com");
  expect(authorize.searchParams.get("scope")).toContain("users:read.email");
  const state = authorize.searchParams.get("state")!;
  return slackCallback(new Request(`http://localhost/api/integrations/slack/callback?code=good-code&state=${encodeURIComponent(state)}`, { headers: { cookie } }));
}

const signed = (body: string, ts = Math.floor(Date.now() / 1000)) => ({
  "x-slack-request-timestamp": String(ts),
  "x-slack-signature": `v0=${createHmac("sha256", SECRET).update(`v0:${ts}:${body}`).digest("hex")}`,
  "Content-Type": "application/x-www-form-urlencoded",
});

async function click(payload: object, headers?: Record<string, string>) {
  const body = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
  return interactions(new Request("http://localhost/api/slack/interactions", { method: "POST", headers: headers ?? signed(body), body }));
}

/** A campaign whose first emails wait for approval, announced in Slack with buttons. */
async function campaignWithApprovals(workspaceId: string) {
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  const base_ = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
  await startOutreach(run.id, run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, 2).map((c) => c.id), { ...base_, autonomy: { first: "approve", followUp: "approve", reply: "approve" } });
  await tick(run.id);
  // First emails don't block anyone: they come in the morning review, not as a ping.
  expect(posts.find((p) => p.path === "/hook")).toBeUndefined();
  await decisionDigests(new Date("2026-11-03T08:30:00+01:00"));
  const hook = posts.find((p) => p.path === "/hook")!;
  return { run: (await getRun(run.id))!, hook };
}

describe("Slack app", () => {
  it("verifies Slack's signature and rejects stale requests", () => {
    const body = "payload=%7B%7D";
    const h = signed(body);
    expect(verifySlackRequest(body, h["x-slack-request-timestamp"], h["x-slack-signature"], SECRET)).toBe(true);
    expect(verifySlackRequest(`${body}x`, h["x-slack-request-timestamp"], h["x-slack-signature"], SECRET)).toBe(false);
    const old = signed(body, Math.floor(Date.now() / 1000) - 600);
    expect(verifySlackRequest(body, old["x-slack-request-timestamp"], old["x-slack-signature"], SECRET)).toBe(false);
  });

  it("installs per agency and never exposes the bot token", async () => {
    const { cookie } = await agency();
    const res = await install(cookie);
    expect(res.headers.get("location")).toContain("/pl/app/team?integration=connected");
    const listed = await (await integrationsGet(new Request("http://localhost/api/integrations", { headers: { cookie } }))).json();
    expect(listed.slack).toBe(true);
    expect(listed.connections).toEqual([expect.objectContaining({ kind: "notify", provider: "slack_app", label: expect.stringContaining("#nabloki") })]);
    expect(JSON.stringify(listed)).not.toContain("xoxb");

    // A forged or someone else's state is refused: back to the settings with a message, nothing saved.
    const bad = await slackCallback(new Request("http://localhost/api/integrations/slack/callback?code=good-code&state=forged", { headers: { cookie } }));
    expect(bad.status).toBe(302);
    expect(bad.headers.get("location")).toMatch(/\/app\/team\?integration=expired$/);
  });

  it("a teammate approves from Slack; the buttons turn into who decided", async () => {
    const { boss, cookie } = await agency();
    await install(cookie);
    const { run, hook } = await campaignWithApprovals(boss.workspaceId!);
    const blocks = hook.body.blocks as { type: string; block_id?: string; elements?: { action_id: string; value?: string; url?: string }[] }[];
    const actions = blocks.filter((b) => b.type === "actions");
    expect(actions).toHaveLength(2);
    // Each card says what each button does, before anyone clicks.
    expect(JSON.stringify(blocks)).toContain("Co się stanie");
    expect(JSON.stringify(blocks)).toContain("To pierwszy kontakt");
    const approve = actions[0].elements!.find((e) => e.action_id === "nabloki_decide_approve")!;
    const messageId = (JSON.parse(approve.value!).k as string).replace("msg:", "");
    expect(actions[0].elements!.find((e) => e.action_id === "nabloki_open")!.url).toContain("/pl/app/inbox?d=msg%3A");

    const payload = (user: string, action = "nabloki_decide_approve", team = "T1", block = actions[0]) => ({
      type: "block_actions",
      team: { id: team },
      user: { id: user },
      response_url: `${base}/respond`,
      actions: [{ action_id: action, value: block.elements!.find((e) => e.action_id === action)!.value, block_id: block.block_id }],
      message: { text: "Nabloki", blocks },
    });

    // Not signed by Slack → nothing happens.
    expect((await click(payload("U_KASIA"), { "x-slack-request-timestamp": "1", "x-slack-signature": "v0=00", "Content-Type": "application/x-www-form-urlencoded" })).status).toBe(401);
    // A person outside the agency, or another Slack workspace, can't approve.
    expect((await click(payload("U_STRANGER"))).status).toBe(200);
    expect((await click(payload("U_KASIA", "nabloki_decide_approve", "T2"))).status).toBe(200);
    let message = (await getRun(run.id))!.outreach!.deals.flatMap((d) => d.messages).find((m) => m.id === messageId)!;
    expect(message.status).toBe("awaiting_approval");
    expect(posts.filter((p) => p.path === "/respond").every((p) => p.body.response_type === "ephemeral")).toBe(true);
    expect(JSON.stringify(posts.at(-2)!.body)).toContain("someone@else.pl");

    // Kasia approves: the message is released and the history says it was her.
    posts.length = 0;
    await click(payload("U_KASIA"));
    const after = (await getRun(run.id))!;
    message = after.outreach!.deals.flatMap((d) => d.messages).find((m) => m.id === messageId)!;
    expect(message.status).toBe("scheduled");
    expect(after.outreach!.events.at(-1)).toMatchObject({ kind: "person_action", by: "kasia@agency.pl", detail: "approve" });
    const update = posts.find((p) => p.path === "/respond")!.body as { replace_original: boolean; blocks: { type: string; block_id?: string; elements?: { text: string }[] }[] };
    expect(update.replace_original).toBe(true);
    const done = update.blocks.find((b) => b.block_id === `done:msg:${messageId}`)!;
    expect(done.elements![0].text).toContain("Kasia");
    expect(update.blocks.filter((b) => b.type === "actions")).toHaveLength(1);

    // Clicking again (or after someone handled it in the app) doesn't send twice.
    posts.length = 0;
    await click(payload("U_KASIA"));
    expect(JSON.stringify(posts[0].body)).toContain("już obsłużona");

    // "Don't send" on the other one cancels it.
    const second = (JSON.parse(actions[1].elements![0].value!).k as string).replace("msg:", "");
    await click(payload("U_KASIA", "nabloki_decide_cancel", "T1", actions[1]));
    expect((await getRun(run.id))!.outreach!.deals.flatMap((d) => d.messages).find((m) => m.id === second)!.status).toBe("cancelled");
  });

  it("without the app, notifications stay plain text with a link", async () => {
    const { boss } = await agency();
    process.env.SLACK_WEBHOOK_URL = `${base}/hook`;
    try {
      const { hook } = await campaignWithApprovals(boss.workspaceId!);
      expect(hook.body.blocks).toBeUndefined();
      expect(String(hook.body.text)).toContain("poranny przegląd");
      expect(String(hook.body.text)).toContain("Start rozmów");
    } finally {
      delete process.env.SLACK_WEBHOOK_URL;
    }
  });
});
