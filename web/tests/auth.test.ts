import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import {
  authenticate,
  AuthError,
  createInvite,
  createReset,
  createSession,
  destroySession,
  hashPassword,
  register,
  resetPassword,
  SESSION_COOKIE,
  userFromSessionToken,
  verifyPassword,
} from "@/lib/auth";
import { requireRun } from "@/lib/auth/access";
import { createNewRun } from "@/lib/agent/pipeline";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-auth-"));
  process.env.ADMIN_EMAIL = "boss@brand.pl";
  process.env.NABLOKI_DEMO = "1";
});

const pw = "correct horse battery";

describe("passwords", () => {
  it("hashes with a salt and verifies", async () => {
    const a = await hashPassword(pw);
    const b = await hashPassword(pw);
    expect(a).not.toBe(b);
    expect(await verifyPassword(pw, a)).toBe(true);
    expect(await verifyPassword("wrong password!", a)).toBe(false);
    expect(await verifyPassword(pw, "garbage")).toBe(false);
  });
});

describe("invite-only registration", () => {
  it("lets the admin email in without an invite, as admin", async () => {
    const u = await register({ email: "Boss@Brand.pl", password: pw, name: "Boss", invite: null });
    expect(u).toMatchObject({ email: "boss@brand.pl", role: "admin" });
  });

  it("requires a valid, unused invite for everyone else", async () => {
    await expect(register({ email: "a@b.pl", password: pw, name: "A", invite: null })).rejects.toThrow("invite_invalid");
    const inv = await createInvite("boss@brand.pl", null);
    const u = await register({ email: "a@b.pl", password: pw, name: "A", invite: inv.code });
    expect(u.role).toBe("member");
    await expect(register({ email: "c@b.pl", password: pw, name: "C", invite: inv.code })).rejects.toThrow("invite_invalid");
  });

  it("binds an invite to an email when given, and rejects short passwords and duplicates", async () => {
    const inv = await createInvite("boss@brand.pl", "only@this.pl");
    await expect(register({ email: "other@this.pl", password: pw, name: "O", invite: inv.code })).rejects.toThrow("invite_other_email");
    await expect(register({ email: "only@this.pl", password: "short", name: "O", invite: inv.code })).rejects.toThrow("password_too_short");
    await register({ email: "only@this.pl", password: pw, name: "O", invite: inv.code });
    await expect(register({ email: "ONLY@this.pl", password: pw, name: "O", invite: null })).rejects.toBeInstanceOf(AuthError);
  });
});

describe("sessions and reset", () => {
  it("signs in, resolves the session and signs out", async () => {
    await register({ email: "boss@brand.pl", password: pw, name: "Boss", invite: null });
    expect(await authenticate("boss@brand.pl", "nope nope nope")).toBeNull();
    const user = (await authenticate("BOSS@brand.pl", pw))!;
    const token = await createSession(user);
    expect((await userFromSessionToken(token))?.email).toBe("boss@brand.pl");
    await destroySession(token);
    expect(await userFromSessionToken(token)).toBeNull();
  });

  it("resets the password with a one-time token", async () => {
    await register({ email: "boss@brand.pl", password: pw, name: "Boss", invite: null });
    expect(await createReset("nobody@x.pl")).toBeNull();
    const raw = (await createReset("boss@brand.pl"))!;
    await resetPassword(raw, "a brand new password");
    expect(await authenticate("boss@brand.pl", "a brand new password")).not.toBeNull();
    await expect(resetPassword(raw, "another password!!")).rejects.toThrow("reset_invalid");
  });
});

describe("run ownership", () => {
  it("only the owner (or an admin) can open a run", async () => {
    const boss = await register({ email: "boss@brand.pl", password: pw, name: "Boss", invite: null });
    const inv1 = await createInvite(boss.email, null);
    const inv2 = await createInvite(boss.email, null);
    const alice = await register({ email: "alice@x.pl", password: pw, name: "Alice", invite: inv1.code });
    const bob = await register({ email: "bob@x.pl", password: pw, name: "Bob", invite: inv2.code });
    const run = await createNewRun({ url: "https://example.com", brief: "", locale: "pl", ownerId: alice.id });

    const req = async (userToken: string | null) =>
      requireRun(new Request("http://x/api", { headers: userToken ? { cookie: `${SESSION_COOKIE}=${userToken}` } : {} }), run.id);

    expect(((await req(null)) as Response).status).toBe(401);
    expect(((await req(await createSession(bob))) as Response).status).toBe(404);
    expect(await req(await createSession(alice))).toMatchObject({ run: { id: run.id } });
    expect(await req(await createSession(boss))).toMatchObject({ run: { id: run.id } });
  });
});
