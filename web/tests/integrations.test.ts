import { mkdtemp, readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// IMAP stand-in: the connection check only logs in and out.
vi.mock("imapflow", () => ({
  ImapFlow: class {
    async connect() {}
    async logout() {}
    async getMailboxLock() {
      return { release() {} };
    }
    async search() {
      return [];
    }
    async *fetch() {}
  },
}));

const { decryptJson, encryptJson, sign, verifySigned } = await import("@/lib/crypto");
const { connectionFor, saveConnection } = await import("@/lib/integrations");
const { mailboxFor, shopifyFor } = await import("@/lib/integrations/accounts");
const { authorizeUrl, exchangeCode, freshToken, readState } = await import("@/lib/integrations/oauth");
const { allowedMailHost } = await import("@/lib/integrations/guard");
const { GET: listRoute, POST: saveRoute } = await import("@/app/api/integrations/route");
const { createSession, register, SESSION_COOKIE } = await import("@/lib/auth");
const { createClient, createWorkspace } = await import("@/lib/workspace");
const { createNewRun, fillGaps } = await import("@/lib/agent/pipeline");
const { setMailerForTests, setOutreachEngineForTests, startOutreach, tick } = await import("@/lib/outreach/runner");
const { demoOutreachEngine } = await import("@/lib/outreach/engine");
const { defaultSettings } = await import("@/lib/outreach/policy");
const { getRun, updateRun } = await import("@/lib/store");

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-int-"));
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  delete process.env.SMTP_HOST;
  delete process.env.NABLOKI_ALLOW_PRIVATE_HOSTS;
});

describe("secrets", () => {
  it("round-trips and refuses to work without a key", () => {
    const sealed = encryptJson({ pass: "tajne" });
    expect(sealed).not.toContain("tajne");
    expect(decryptJson(sealed)).toEqual({ pass: "tajne" });
    const signed = sign("payload");
    expect(verifySigned(signed)).toBe("payload");
    expect(verifySigned(`${signed}x`)).toBeNull();
    delete process.env.NABLOKI_SECRET_KEY;
    expect(() => encryptJson({})).toThrow("secret_key_missing");
  });
});

describe("which account a campaign uses", () => {
  it("client's own, then the agency's default, then the environment", async () => {
    const ws = await createWorkspace("Agencja");
    const a = await createClient({ workspaceId: ws.id, name: "A", url: "https://a.pl" });
    const b = await createClient({ workspaceId: ws.id, name: "B", url: "https://b.pl" });
    const smtp = (user: string) => ({ smtpHost: "smtp.x.pl", smtpPort: 465, imapHost: "imap.x.pl", imapPort: 993, user, pass: "p", from: user });

    expect(await mailboxFor({ workspaceId: ws.id, clientId: a.id })).toBeNull();
    process.env.SMTP_HOST = "smtp.env.pl";
    process.env.SMTP_USER = "env@x.pl";
    process.env.SMTP_PASS = "p";
    expect((await mailboxFor({ workspaceId: ws.id, clientId: a.id }))!.from).toBe("env@x.pl");

    await saveConnection({ workspaceId: ws.id, clientId: null, kind: "mailbox", provider: "smtp", label: "agencja@x.pl", secret: smtp("agencja@x.pl") });
    await saveConnection({ workspaceId: ws.id, clientId: a.id, kind: "mailbox", provider: "smtp", label: "a@x.pl", secret: smtp("a@x.pl") });
    expect((await mailboxFor({ workspaceId: ws.id, clientId: a.id }))!.from).toBe("a@x.pl");
    expect((await mailboxFor({ workspaceId: ws.id, clientId: b.id }))!.from).toBe("agencja@x.pl");

    await saveConnection({ workspaceId: ws.id, clientId: a.id, kind: "shopify", provider: "shopify", label: "A", secret: { domain: "a.myshopify.com", token: "shpat_x" } });
    expect(await shopifyFor({ workspaceId: ws.id, clientId: a.id })).toEqual({ domain: "a.myshopify.com", token: "shpat_x" });
    expect(await shopifyFor({ workspaceId: ws.id, clientId: b.id })).toBeNull();

    // Another agency's connections never apply.
    const other = await createWorkspace("Inna");
    expect(await connectionFor(other.id, undefined, "mailbox")).toBeNull();
  });

  it("the negotiator sends from the client's mailbox", async () => {
    const ws = await createWorkspace("Agencja");
    const client = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    await saveConnection({
      workspaceId: ws.id,
      clientId: client.id,
      kind: "mailbox",
      provider: "smtp",
      label: "collabs@lumi.pl",
      secret: { smtpHost: "smtp.lumi.pl", smtpPort: 465, imapHost: "imap.lumi.pl", imapPort: 993, user: "collabs@lumi.pl", pass: "p", from: "collabs@lumi.pl" },
    });
    process.env.NABLOKI_DEMO = "1";
    process.env.NABLOKI_DEMO_DELAY_MS = "0";
    process.env.NABLOKI_DEMO_DAY_MS = "120";
    process.env.NABLOKI_DEMO_HOUR_MS = "40";
    const r = await createNewRun({ url: client.url, brief: "", locale: "pl", workspaceId: ws.id, clientId: client.id });
    await fillGaps(r.id);
    // A real (non-demo) campaign, so mail goes through the mailer.
    await updateRun(r.id, (x) => {
      x.demo = false;
    });
    const run = (await getRun(r.id))!;
    const used: string[] = [];
    setOutreachEngineForTests(demoOutreachEngine);
    setMailerForTests({
      send: async (_mail, account) => {
        used.push(account?.from ?? "none");
        return { messageId: `<t-${used.length}@lumi.pl>` };
      },
      fetch: async () => [],
    });
    const settings = { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), autonomy: { first: "auto" as const, followUp: "auto" as const, reply: "auto" as const } };
    const withEmail = run.creators.find((c) => c.name.length % 5 !== 0)!;
    await startOutreach(run.id, [withEmail.id], settings);
    for (let i = 0; i < 4; i++) await tick(run.id);
    setMailerForTests(null);
    setOutreachEngineForTests(null);
    expect(used.length).toBeGreaterThan(0);
    expect(new Set(used)).toEqual(new Set(["collabs@lumi.pl"]));
  }, 15000);
});

describe("OAuth (Google) against a local token endpoint", () => {
  let server: Server;
  const calls: URLSearchParams[] = [];
  const idToken = `x.${Buffer.from(JSON.stringify({ email: "Collabs@Lumi.pl" })).toString("base64url")}.y`;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", () => {
        const p = new URLSearchParams(body);
        calls.push(p);
        res.setHeader("Content-Type", "application/json");
        if (p.get("grant_type") === "authorization_code") res.end(JSON.stringify({ access_token: "at-1", refresh_token: "rt-1", expires_in: 3600, id_token: idToken }));
        else res.end(JSON.stringify({ access_token: "at-2", expires_in: 3600 }));
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    process.env.GOOGLE_TOKEN_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/token`;
    process.env.GOOGLE_CLIENT_ID = "cid";
    process.env.GOOGLE_CLIENT_SECRET = "csecret";
  });
  afterAll(() => server.close());

  it("signs the state, exchanges the code and refreshes expired tokens", async () => {
    const url = new URL(authorizeUrl("google", "https://app.test", { ws: "w1", client: "c1", user: "u1", locale: "pl" }));
    expect(url.searchParams.get("client_id")).toBe("cid");
    expect(url.searchParams.get("redirect_uri")).toBe("https://app.test/api/integrations/oauth/google/callback");
    const state = url.searchParams.get("state")!;
    expect(readState(state, "u1")).toMatchObject({ ws: "w1", client: "c1" });
    expect(readState(state, "someone-else")).toBeNull();
    expect(readState(`${state}x`, "u1")).toBeNull();

    const secret = await exchangeCode("google", "code-1", "https://app.test");
    expect(secret).toMatchObject({ email: "collabs@lumi.pl", refreshToken: "rt-1", accessToken: "at-1" });
    expect(calls[0].get("client_secret")).toBe("csecret");

    const fresh = await freshToken("google", secret);
    expect(fresh.changed).toBe(false);
    const refreshed = await freshToken("google", { ...secret, expiresAt: Date.now() - 1 });
    expect(refreshed).toMatchObject({ changed: true, secret: { accessToken: "at-2", refreshToken: "rt-1" } });
  });
});

describe("integrations API", () => {
  let smtp: SMTPServer;
  let smtpPort = 0;
  beforeAll(async () => {
    smtp = new SMTPServer({ secure: false, disabledCommands: ["STARTTLS"], allowInsecureAuth: true, onAuth: (a, _s, cb) => cb(null, { user: a.username }) });
    await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
    smtpPort = (smtp.server.address() as AddressInfo).port;
  });
  afterAll(() => smtp.close());

  async function owner() {
    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    const client = await createClient({ workspaceId: boss.workspaceId!, name: "Lumi", url: "https://lumi.pl" });
    return { cookie: `${SESSION_COOKIE}=${await createSession(boss)}`, client };
  }
  const post = (cookie: string, body: object) =>
    saveRoute(new Request("http://localhost/api/integrations", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify(body) }));
  const mailbox = (clientId: string, host = "127.0.0.1") => ({ kind: "mailbox", clientId, smtpHost: host, smtpPort, imapHost: host, imapPort: 1993, user: "collabs@lumi.pl", pass: "app-password-123", from: "" });

  it("checks the mailbox, stores the password encrypted and never returns it", async () => {
    const { cookie, client } = await owner();
    expect((await post(cookie, mailbox(client.id))).status).toBe(400); // private host refused by default
    process.env.NABLOKI_ALLOW_PRIVATE_HOSTS = "1";
    const res = await post(cookie, mailbox(client.id));
    expect(res.status).toBe(201);
    const listed = await listRoute(new Request(`http://localhost/api/integrations?clientId=${client.id}`, { headers: { cookie } }));
    const text = await listed.text();
    expect(text).toContain("collabs@lumi.pl");
    expect(text).not.toContain("app-password-123");
    expect(text).not.toContain('"secret"');
    const stored = await readFile(path.join(process.env.NABLOKI_DATA_DIR!, "connections.json"), "utf8");
    expect(stored).not.toContain("app-password-123");
  });

  it("refuses a mailbox that doesn't answer, and other agencies' clients", async () => {
    process.env.NABLOKI_ALLOW_PRIVATE_HOSTS = "1";
    const { cookie, client } = await owner();
    const dead = { ...mailbox(client.id), smtpPort: 1 };
    const res = await post(cookie, dead);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("connection_failed");
    const stranger = await createClient({ workspaceId: (await createWorkspace("Inna")).id, name: "X", url: "https://x.pl" });
    expect((await post(cookie, mailbox(stranger.id))).status).toBe(404);
  });

  it("guards hosts and needs a secret key", async () => {
    expect(allowedMailHost("smtp.gmail.com")).toBe(true);
    expect(allowedMailHost("localhost")).toBe(false);
    expect(allowedMailHost("10.0.0.5")).toBe(false);
    expect(allowedMailHost("192.168.1.1")).toBe(false);
    const { cookie, client } = await owner();
    delete process.env.NABLOKI_SECRET_KEY;
    expect((await post(cookie, mailbox(client.id, "smtp.gmail.com"))).status).toBe(409);
  });
});
