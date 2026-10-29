import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createInvite, createSession, getUser, register, saveUser, SESSION_COOKIE } from "@/lib/auth";
import { canAccessRun, requireClient } from "@/lib/auth/access";
import { brandMemory } from "@/lib/agent/memory";
import { createNewRun } from "@/lib/agent/pipeline";
import { getRun, updateRun } from "@/lib/store";
import { clientForUrl, createClient, listClients } from "@/lib/workspace";
import { migrateUser } from "@/lib/workspace/migrate";

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-ws-"));
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  process.env.NABLOKI_DEMO = "1";
});

describe("agencies and teams", () => {
  it("a platform invite starts a new agency; a teammate invite joins one", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    expect(boss).toMatchObject({ workspaceRole: "owner" });
    expect(boss.workspaceId).toBeTruthy();

    const teammate = await createInvite(boss.email, "kasia@agency.pl", boss.workspaceId!);
    const kasia = await register({ email: "kasia@agency.pl", password: pw, name: "Kasia", invite: teammate.code });
    expect(kasia).toMatchObject({ workspaceId: boss.workspaceId, workspaceRole: "member" });

    const platform = await createInvite(boss.email, null);
    const other = await register({ email: "other@agency2.pl", password: pw, name: "Other", invite: platform.code });
    expect(other.workspaceId).not.toBe(boss.workspaceId);
    expect(other.workspaceRole).toBe("owner");
  });

  it("everyone in the agency sees its campaigns and clients; other agencies don't", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    const kasia = await register({ email: "kasia@agency.pl", password: pw, name: "Kasia", invite: (await createInvite(boss.email, null, boss.workspaceId!)).code });
    const other = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite(boss.email, null)).code });
    const client = await createClient({ workspaceId: boss.workspaceId!, name: "Lumi", url: "https://lumi.pl" });
    const run = await createNewRun({ url: client.url, brief: "", locale: "pl", ownerId: boss.id, workspaceId: boss.workspaceId, clientId: client.id });

    expect(canAccessRun(kasia, run)).toBe(true);
    expect(canAccessRun(other, run)).toBe(false);
    const req = async (u: typeof boss) => requireClient(new Request("http://x", { headers: { cookie: `${SESSION_COOKIE}=${await createSession(u)}` } }), client.id);
    expect(await req(kasia)).toMatchObject({ client: { id: client.id } });
    expect(((await req(other)) as Response).status).toBe(404);
  });

  it("reuses one client per website", async () => {
    const a = await clientForUrl("ws1", "https://www.lumi.pl/sklep", "Lumi");
    const b = await clientForUrl("ws1", "https://lumi.pl", "Lumi");
    const c = await clientForUrl("ws2", "https://lumi.pl", "Lumi");
    expect(b.id).toBe(a.id);
    expect(c.id).not.toBe(a.id);
  });
});

describe("migration of pre-agency accounts", () => {
  it("creates a workspace and clients for existing campaigns, once", async () => {
    const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
    // Simulate an account and campaigns from before agencies existed.
    const legacy = { ...boss, workspaceId: undefined, workspaceRole: undefined };
    await saveUser(legacy);
    const r1 = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", ownerId: boss.id });
    const r2 = await createNewRun({ url: "https://www.lumi.pl/x", brief: "", locale: "pl", ownerId: boss.id });
    const r3 = await createNewRun({ url: "https://other.pl", brief: "", locale: "pl", ownerId: boss.id });

    const migrated = await migrateUser(legacy);
    expect(migrated.workspaceRole).toBe("owner");
    expect((await getUser(boss.email))?.workspaceId).toBe(migrated.workspaceId);
    const runs = await Promise.all([r1, r2, r3].map((r) => getRun(r.id)));
    expect(runs.every((r) => r?.workspaceId === migrated.workspaceId)).toBe(true);
    expect(runs[0]!.clientId).toBe(runs[1]!.clientId);
    expect(runs[2]!.clientId).not.toBe(runs[0]!.clientId);
    expect(await listClients(migrated.workspaceId!)).toHaveLength(2);

    // Running it again changes nothing.
    expect((await migrateUser(migrated)).workspaceId).toBe(migrated.workspaceId);
    expect(await listClients(migrated.workspaceId!)).toHaveLength(2);
  });
});

describe("brand memory stays within the agency", () => {
  it("doesn't use another agency's ratings for the same brand", async () => {
    const mk = async (ws: string, name: string) => {
      const r = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws });
      await updateRun(r.id, (x) => {
        x.outreach = {
          deals: [
            {
              creatorName: name,
              status: "agreed",
              email: null,
              creatorId: "c",
              production: { results: { rating: { label: "ambassador", score: 90, reasons: [] } } },
            },
          ],
        } as never;
      });
    };
    await mk("wsA", "Ola");
    await mk("wsB", "Kasia");
    const memA = await brandMemory("https://lumi.pl", undefined, { workspaceId: "wsA" });
    expect(memA.ambassadors.map((a) => a.name)).toEqual(["Ola"]);
  });
});
