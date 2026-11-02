import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PATCH as adminPatch } from "@/app/api/admin/workspaces/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { POST as verifyRoute } from "@/app/api/auth/verify/route";
import { POST as clientsRoute } from "@/app/api/clients/route";
import { POST as runsRoute } from "@/app/api/runs/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, getUser, register, SESSION_COOKIE } from "@/lib/auth";
import { accessForWorkspace } from "@/lib/billing";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { getRun } from "@/lib/store";
import { createWorkspace, getWorkspace, listClients, workspaceKind } from "@/lib/workspace";

// Route handlers schedule work with next/server's after(), which needs a request scope.
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), after: () => {} }));

const pw = "correct horse battery";
const inbox: string[] = [];
let smtp: SMTPServer;
let ipSeq = 0;

beforeAll(async () => {
  smtp = new SMTPServer({
    secure: false,
    disabledCommands: ["STARTTLS"],
    allowInsecureAuth: true,
    onAuth: (auth, _s, cb) => cb(null, { user: auth.username }),
    onData(stream, _session, cb) {
      let raw = "";
      stream.on("data", (c) => (raw += c));
      stream.on("end", () => {
        inbox.push(raw);
        cb();
      });
    },
  });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", r));
});
afterAll(() => smtp.close());

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-signup-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "admin@nabloki.pl";
  process.env.NABLOKI_OPEN_SIGNUP = "1";
  Object.assign(process.env, { SMTP_HOST: "127.0.0.1", SMTP_PORT: String((smtp.server.address() as AddressInfo).port), SMTP_USER: "system@nabloki.pl", SMTP_PASS: "x" });
  delete process.env.STRIPE_SECRET_KEY;
  inbox.length = 0;
});

const signup = (body: object, ip = `10.0.0.${++ipSeq}`) =>
  registerRoute(new Request("http://localhost/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json", "x-forwarded-for": ip }, body: JSON.stringify({ password: pw, name: "Ola", ...body }) }));
const cookieOf = (res: Response) => /nabloki_session=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")![1];
// Emails are quoted-printable: join soft line breaks and decode "=3D" before reading the link.
const linkIn = (raw: string) => /verify\?token=([\w-]+)/.exec(raw.replace(/=\r?\n/g, "").replace(/=3D/g, "="))![1];

describe("open sign-up", () => {
  it("stays invite-only without the flag or without a system mailbox", async () => {
    delete process.env.NABLOKI_OPEN_SIGNUP;
    await expect(register({ email: "a@x.pl", password: pw, name: "A", invite: null })).rejects.toThrow("invite_invalid");
    process.env.NABLOKI_OPEN_SIGNUP = "1";
    delete process.env.SMTP_HOST;
    await expect(register({ email: "a@x.pl", password: pw, name: "A", invite: null })).rejects.toThrow("invite_invalid");
  });

  it("a brand signs up, confirms its email and only then may start work", async () => {
    const res = await signup({ email: "ola@lumi.pl", kind: "brand", company: "Lumi", url: "lumi.pl" });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ needsVerification: true, user: { emailVerifiedAt: null, workspaceRole: "owner" } });
    const user = (await getUser("ola@lumi.pl"))!;
    const ws = (await getWorkspace(user.workspaceId!))!;
    expect(ws).toMatchObject({ kind: "brand", name: "Lumi", unverified: true });
    expect(await listClients(ws.id)).toEqual([expect.objectContaining({ name: "Lumi", url: "https://lumi.pl" })]);

    // Nothing starts before the email is confirmed.
    const cookie = `${SESSION_COOKIE}=${cookieOf(res)}`;
    const blocked = await runsRoute(new Request("http://localhost/api/runs", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ url: "lumi.pl", brief: "" }) }));
    expect(blocked.status).toBe(402);
    expect(await blocked.json()).toEqual({ error: "unverified" });

    expect(inbox).toHaveLength(1);
    const token = linkIn(inbox[0]);
    const verify = (t: string) => verifyRoute(new Request("http://localhost/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: t }) }));
    expect((await verify(token)).status).toBe(200);
    expect((await verify(token)).status).toBe(400);
    expect((await getUser("ola@lumi.pl"))!.emailVerifiedAt).toBeTruthy();
    expect(await accessForWorkspace(ws.id)).toMatchObject({ readOnly: false, clientLimit: 1 });

    // A brand has one client (itself); its campaigns always belong to it.
    const another = await clientsRoute(new Request("http://localhost/api/clients", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ name: "Inny", url: "inny.pl" }) }));
    expect(another.status).toBe(403);
    const run = await runsRoute(new Request("http://localhost/api/runs", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ url: "zupelnie-inna.pl", brief: "" }) }));
    expect(run.status).toBe(201);
    const { id } = await run.json();
    expect((await getRun(id))!).toMatchObject({ clientId: (await listClients(ws.id))[0].id, input: { url: "https://lumi.pl" } });
  });

  it("an agency signs up without a website; a brand needs one", async () => {
    expect((await signup({ email: "a@fala.pl", kind: "agency", company: "Studio Fala" })).status).toBe(201);
    const ws = (await getWorkspace((await getUser("a@fala.pl"))!.workspaceId!))!;
    expect(ws).toMatchObject({ kind: "agency", name: "Studio Fala" });
    expect(await listClients(ws.id)).toEqual([]);
    expect(await (await signup({ email: "b@x.pl", kind: "brand", company: "X" })).json()).toEqual({ error: "url_required" });
  });

  it("limits sign-ups per address, and older accounts stay agencies", async () => {
    const statuses = [];
    for (let i = 0; i < 6; i++) statuses.push((await signup({ email: `u${i}@x.pl`, kind: "agency", company: "X" }, "10.9.9.9")).status);
    expect(statuses).toEqual([201, 201, 201, 201, 201, 429]);
    expect(workspaceKind(await createWorkspace("Stara agencja"))).toBe("agency");
  });
});

describe("brand trial and suspension", () => {
  it("a brand on its trial runs one campaign with at most 20 creators", async () => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    try {
      const res = await signup({ email: "ola@lumi.pl", kind: "brand", company: "Lumi", url: "lumi.pl" });
      await verifyRoute(new Request("http://localhost/api/auth/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: linkIn(inbox[0]) }) }));
      const cookie = `${SESSION_COOKIE}=${cookieOf(res)}`;
      const start = () => runsRoute(new Request("http://localhost/api/runs", { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ url: "lumi.pl", brief: "" }) }));
      const first = await start();
      expect(first.status).toBe(201);
      expect(await (await start()).json()).toMatchObject({ error: "trial_limit", limit: 1 });

      const { id } = await first.json();
      await fillGaps(id);
      const run = (await getRun(id))!;
      expect(run.creators.length).toBeGreaterThan(20);
      const settings = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
      await expect(startOutreach(id, run.creators.slice(0, 21).map((c) => c.id), settings)).rejects.toThrow("trial_limit");
      await startOutreach(id, run.creators.slice(0, 20).map((c) => c.id), settings);
    } finally {
      delete process.env.STRIPE_SECRET_KEY;
    }
  });

  it("an admin can suspend an account: read-only, nothing goes out", async () => {
    const admin = await register({ email: "admin@nabloki.pl", password: pw, name: "Admin", invite: null });
    const res = await signup({ email: "spam@x.pl", kind: "agency", company: "Spam" });
    const ws = (await getUser("spam@x.pl"))!.workspaceId!;
    const patch = (cookie: string, suspended: boolean) => adminPatch(new Request("http://localhost/api/admin/workspaces", { method: "PATCH", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ id: ws, suspended }) }));
    expect((await patch(`${SESSION_COOKIE}=${cookieOf(res)}`, true)).status).toBe(403);
    expect((await patch(`${SESSION_COOKIE}=${await createSession(admin)}`, true)).status).toBe(200);
    expect(await accessForWorkspace(ws)).toMatchObject({ readOnly: true, reason: "suspended" });

    const run = await createNewRun({ url: "https://x.pl", brief: "", locale: "pl", workspaceId: ws });
    await fillGaps(run.id);
    const r = (await getRun(run.id))!;
    await expect(startOutreach(r.id, [r.creators[0].id], defaultSettings({ brand: r.brand!, currency: "PLN", locale: "pl" }))).rejects.toThrow("read_only");
  });
});
