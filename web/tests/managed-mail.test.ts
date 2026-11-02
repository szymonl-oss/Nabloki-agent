import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { POST as eventsRoute } from "@/app/api/mail/events/route";
import { POST as inboundRoute } from "@/app/api/mail/inbound/route";
import { brandMemory, isOptedOut } from "@/lib/agent/memory";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { mailboxFor } from "@/lib/integrations/accounts";
import { demoOutreachEngine } from "@/lib/outreach/engine";
import { managedAccount, warmupLimit } from "@/lib/outreach/managed";
import { defaultSettings } from "@/lib/outreach/policy";
import { setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";
import { createWorkspace } from "@/lib/workspace";

const received: { from: string; to: string[]; raw: string }[] = [];
let smtp: SMTPServer;

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false,
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    onAuth: (auth, _s, cb) => cb(null, { user: auth.username }),
    onData(stream, session, cb) {
      let raw = "";
      stream.on("data", (c) => (raw += c));
      stream.on("end", () => {
        received.push({ from: session.envelope.mailFrom ? session.envelope.mailFrom.address : "", to: session.envelope.rcptTo.map((r) => r.address), raw });
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
});
afterAll(() => smtp.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-managed-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  Object.assign(process.env, {
    MANAGED_MAIL_DOMAIN: "collabs.test",
    MANAGED_SMTP_HOST: "127.0.0.1",
    MANAGED_SMTP_PORT: String((smtp.server.address() as AddressInfo).port),
    MANAGED_SMTP_USER: "relay",
    MANAGED_SMTP_PASS: "x",
    MANAGED_INBOUND_SECRET: "inbound-secret",
  });
  delete process.env.SMTP_HOST;
  received.length = 0;
  setOutreachEngineForTests(demoOutreachEngine);
});
afterEach(() => setOutreachEngineForTests(null));

/** A real (non-demo) campaign with no mailbox connected: it writes from the managed address. */
async function campaign(name = "Lumi Skin", creators = 3, ticks = 2) {
  const ws = await createWorkspace(name, { kind: "brand" });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws.id });
  await fillGaps(created.id);
  await updateRun(created.id, (r) => (r.demo = false));
  const run = (await getRun(created.id))!;
  // Demo creators whose name length is a multiple of 5 have no public email: skip them.
  const ids = run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, creators).map((c) => c.id);
  await startOutreach(run.id, ids, { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, dailyLimit: 50, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
  // Contacts are looked up a few per tick.
  for (let i = 0; i < ticks; i++) await tick(run.id);
  return { ws, run: (await getRun(run.id))! };
}

const post = (route: typeof inboundRoute, body: string, type: string, key = "inbound-secret") =>
  route(new Request(`http://localhost/api/mail/x?key=${key}`, { method: "POST", headers: { "Content-Type": type }, body }));

describe("managed mailbox", () => {
  it("is off without its settings; a connected or installation mailbox is used as before", async () => {
    delete process.env.MANAGED_MAIL_DOMAIN;
    const ws = await createWorkspace("Lumi");
    expect(await managedAccount(ws.id)).toBeNull();
    expect(await mailboxFor({ workspaceId: ws.id })).toBeNull();
    expect((await post(inboundRoute, "{}", "application/json")).status).toBe(404);
  });

  it("gives each account its own address and sends with a per-conversation reply address", async () => {
    const a = await createWorkspace("Lumi Skin");
    const b = await createWorkspace("Lumi Skin");
    expect((await managedAccount(a.id))!.from).toBe("lumi-skin@collabs.test");
    expect((await managedAccount(b.id))!.from).toBe("lumi-skin-2@collabs.test");

    const { run } = await campaign("Fala Kosmetyki");
    const sent = run.outreach!.deals.filter((d) => d.messages.some((m) => m.status === "sent"));
    expect(sent.length).toBeGreaterThan(0);
    expect(received.length).toBe(sent.length);
    expect(received[0].from).toBe("fala-kosmetyki@collabs.test");
    const deal = sent.find((d) => received[0].to.includes(d.email!))!;
    expect(received[0].raw).toMatch(new RegExp(`Reply-To: fala-kosmetyki\\+${deal.id}@collabs\\.test`, "i"));
  });

  it("warms a new sender up: at most 10 emails on the first days", async () => {
    expect(warmupLimit(null)).toBe(10);
    expect(warmupLimit(new Date(Date.now() - 5 * 86_400_000).toISOString())).toBe(20);
    expect(warmupLimit(new Date(Date.now() - 20 * 86_400_000).toISOString())).toBe(Infinity);
    const { run } = await campaign("Duzo", 14, 8);
    expect(run.outreach!.deals.filter((d) => d.email).length).toBeGreaterThan(10);
    expect(received.length).toBe(10);
  });

  it("takes replies by webhook (JSON or raw MIME) only with the secret, into the right conversation", async () => {
    const { run } = await campaign("Lumi Skin", 2);
    const [d1, d2] = run.outreach!.deals.filter((d) => d.status === "contacted");
    const json = JSON.stringify({ from: `Ola <${d1.email}>`, to: [`lumi-skin+${d1.id}@collabs.test`], subject: "Re: Współpraca", text: "Brzmi super, jakie są warunki?", messageId: "<r1@creator.pl>" });
    expect((await post(inboundRoute, json, "application/json", "wrong")).status).toBe(401);
    expect(await (await post(inboundRoute, json, "application/json")).json()).toEqual({ queued: true });
    const raw = [`From: ${d2.email}`, "To: lumi-skin@collabs.test", "Subject: Re: Współpraca", "Message-ID: <r2@creator.pl>", "Content-Type: text/plain; charset=utf-8", "", "Chętnie, napiszcie więcej."].join("\r\n");
    expect(await (await post(inboundRoute, raw, "message/rfc822")).json()).toEqual({ queued: true });
    // Not ours: accepted (no retries) but not queued.
    expect(await (await post(inboundRoute, JSON.stringify({ from: "x@y.pl", to: ["someone@else.pl"], text: "?" }), "application/json")).json()).toEqual({ queued: false });

    await tick(run.id);
    const deals = (await getRun(run.id))!.outreach!.deals;
    expect(deals.find((d) => d.id === d1.id)!.messages.some((m) => m.direction === "in" && m.body.includes("jakie są warunki"))).toBe(true);
    expect(deals.find((d) => d.id === d2.id)!.messages.some((m) => m.direction === "in" && m.body.includes("napiszcie więcej"))).toBe(true);
    // Processed once only, even if the provider posts the same reply again.
    await post(inboundRoute, json, "application/json");
    await tick(run.id);
    expect((await getRun(run.id))!.outreach!.deals.find((d) => d.id === d1.id)!.messages.filter((m) => m.messageId === "<r1@creator.pl>")).toHaveLength(1);
  });

  it("bounced addresses are never mailed again; many bounces pause the account", async () => {
    const { ws, run } = await campaign("Lumi Skin", 1);
    const email = run.outreach!.deals.find((d) => d.email)!.email!;
    const event = (e: object) => post(eventsRoute, JSON.stringify(e), "application/json");
    expect((await event({ type: "bounce", email, from: "lumi-skin@collabs.test" })).status).toBe(200);
    expect(isOptedOut(await brandMemory("https://lumi.pl", undefined, { workspaceId: ws.id }), { name: "Ktoś" }, email)).toBe(true);

    expect(await (await event({ events: ["a", "b", "c", "d"].map((x) => ({ type: "bounce", email: `${x}@gone.pl`, from: "lumi-skin@collabs.test" })) })).json()).toEqual({ handled: 4 });
    expect((await getRun(run.id))!.outreach!.paused).toBe(true);
  });
});
