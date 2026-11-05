// Owners take people off the team and cancel invitations; nobody else can.
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { DELETE } from "@/app/api/workspaces/current/members/route";
import { createInvite, createReset, createSession, getUser, listInvites, register, resetPassword, SESSION_COOKIE, userFromSessionToken } from "@/lib/auth";

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-team-"));
  process.env.ADMIN_EMAIL = "boss@agency.pl";
});

const del = (raw: string, body: Record<string, unknown>) =>
  DELETE(new Request("http://localhost/api/workspaces/current/members", { method: "DELETE", headers: { cookie: `${SESSION_COOKIE}=${raw}`, "Content-Type": "application/json" }, body: JSON.stringify(body) }));

describe("team members", () => {
  it("the owner removes a teammate: signed out everywhere and gone", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    const inv = await createInvite(boss.email, "kasia@agency.pl", boss.workspaceId!);
    const kasia = await register({ email: "kasia@agency.pl", password: pw, name: "Kasia", invite: inv.code });
    const bossRaw = await createSession(boss);
    const kasiaRaw = await createSession(kasia);

    // A teammate can't remove anyone, and the owner can't remove themselves.
    expect((await del(kasiaRaw, { email: boss.email })).status).toBe(403);
    expect((await del(bossRaw, { email: boss.email })).status).toBe(400);

    expect((await del(bossRaw, { email: "KASIA@agency.pl" })).status).toBe(200);
    expect(await userFromSessionToken(kasiaRaw)).toBeNull();
    expect(await getUser("kasia@agency.pl")).toBeNull();
    expect(await userFromSessionToken(bossRaw)).not.toBeNull();
    expect((await del(bossRaw, { email: "kasia@agency.pl" })).status).toBe(404);
  });

  it("the owner cancels an unused invitation, only in their own agency", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    const inv = await createInvite(boss.email, "ola@agency.pl", boss.workspaceId!);
    const other = await createInvite(boss.email, "x@other.pl", "another-workspace");
    const bossRaw = await createSession(boss);
    expect((await del(bossRaw, { code: other.code })).status).toBe(404);
    expect((await del(bossRaw, { code: inv.code })).status).toBe(200);
    const codes = (await listInvites()).map((i) => i.code);
    expect(codes).not.toContain(inv.code);
    expect(codes).toContain(other.code);
    await expect(register({ email: "ola@agency.pl", password: pw, name: "Ola", invite: inv.code })).rejects.toThrow();
  });

  it("a new password signs out every other device", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    const laptop = await createSession(boss);
    const phone = await createSession(boss);
    await resetPassword((await createReset(boss.email))!, "a brand new password");
    expect(await userFromSessionToken(laptop)).toBeNull();
    expect(await userFromSessionToken(phone)).toBeNull();
  });
});
