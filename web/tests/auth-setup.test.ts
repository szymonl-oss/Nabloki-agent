import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as registerRoute } from "@/app/api/auth/register/route";
import { register } from "@/lib/auth";

const post = (route: (r: Request) => Promise<Response>, body: object) =>
  route(new Request("http://localhost/api/auth/x", { method: "POST", headers: { "Content-Type": "application/json", "x-real-ip": `ip-${Math.random()}` }, body: JSON.stringify(body) }));

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-auth-setup-"));
  process.env.ADMIN_EMAIL = "owner@nabloki.test";
});
afterEach(() => {
  delete process.env.VERCEL;
  delete process.env.NABLOKI_OPEN_SIGNUP;
});

describe("first sign-in on a new server says what's missing", () => {
  it("on Vercel without a database, sign-up and sign-in say the database is missing", async () => {
    process.env.VERCEL = "1";
    const r1 = await post(registerRoute, { name: "O", email: "owner@nabloki.test", password: "correct horse battery", invite: null });
    expect(r1.status).toBe(503);
    expect(await r1.json()).toEqual({ error: "database_missing" });
    const r2 = await post(login, { email: "owner@nabloki.test", password: "x" });
    expect(await r2.json()).toEqual({ error: "database_missing" });
    // A database named the way some Vercel integrations name it counts too.
    const { storageProblem } = await import("@/lib/db");
    process.env.POSTGRES_URL = "postgres://u@db.example/x";
    expect(storageProblem()).toBeNull();
    delete process.env.POSTGRES_URL;
  });

  it("the admin's address without an account is told to sign up first; other addresses get the usual message", async () => {
    expect(await (await post(login, { email: "owner@nabloki.test", password: "whatever123" })).json()).toEqual({ error: "admin_not_registered" });
    expect(await (await post(login, { email: "someone@else.pl", password: "whatever123" })).json()).toEqual({ error: "invalid_credentials" });
    await register({ email: "owner@nabloki.test", password: "correct horse battery", name: "O", invite: null });
    expect(await (await post(login, { email: "owner@nabloki.test", password: "wrong password" })).json()).toEqual({ error: "invalid_credentials" });
    expect((await post(login, { email: "owner@nabloki.test", password: "correct horse battery" })).status).toBe(200);
  });

  it("without an invitation and without ADMIN_EMAIL, sign-up says to set the admin address", async () => {
    delete process.env.ADMIN_EMAIL;
    const r = await post(registerRoute, { name: "O", email: "owner@nabloki.test", password: "correct horse battery", invite: null });
    expect(await r.json()).toEqual({ error: "admin_email_missing" });
  });
});
