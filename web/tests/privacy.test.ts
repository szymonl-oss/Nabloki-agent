import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as eraseRoute } from "@/app/api/creators/[key]/erase/route";
import { GET as exportRoute } from "@/app/api/creators/[key]/export/route";
import { GET as healthRoute } from "@/app/api/health/route";
import { DELETE as deleteWorkspaceRoute } from "@/app/api/workspaces/current/route";
import { brandMemory, isOptedOut } from "@/lib/agent/memory";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createInvite, createSession, getUser, register, SESSION_COOKIE } from "@/lib/auth";
import { tools } from "@/lib/chat/tools";
import { buildRoster, updateCreatorRecord } from "@/lib/creators";
import { rateLimit } from "@/lib/guard";
import { applyAction } from "@/lib/outreach/actions";
import { retentionSweep, staleCreators } from "@/lib/privacy";
import { getRun, updateRun } from "@/lib/store";
import { createClient, getWorkspace, listClients } from "@/lib/workspace";

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-privacy-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  delete process.env.RETENTION_DAYS;
});

async function agency() {
  const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
  const kasia = await register({ email: "kasia@agency.pl", password: pw, name: "Kasia", invite: (await createInvite(boss.email, null, boss.workspaceId!)).code });
  const ws = boss.workspaceId!;
  const client = await createClient({ workspaceId: ws, name: "Lumi", url: "https://lumi.pl" });
  const run = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws, clientId: client.id });
  await fillGaps(run.id);
  // Hand the first creator over so there is a conversation, an address and a note to export and erase.
  await updateRun(run.id, (r) => (r.creators[0].vote = "up"));
  await tools.hand_over({ runId: run.id, locale: "pl", work: [], cards: [] }, { creators: "liked" });
  const dealId = (await getRun(run.id))!.outreach!.deals[0].id;
  await applyAction(run.id, { action: "note", dealId, text: "Prywatny numer w notatce" }, boss.email);
  return {
    ws,
    run: (await getRun(run.id))!,
    boss: `${SESSION_COOKIE}=${await createSession(boss)}`,
    kasia: `${SESSION_COOKIE}=${await createSession(kasia)}`,
  };
}

const ctx = (key: string) => ({ params: Promise.resolve({ key }) });
const erase = (cookie: string, key: string, confirm: string) =>
  eraseRoute(new Request(`http://localhost/api/creators/${key}/erase`, { method: "POST", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ confirm }) }), ctx(key));

describe("creator rights", () => {
  it("exports everything the agency holds about one creator", async () => {
    const { ws, run, kasia } = await agency();
    const creator = run.creators[0];
    const entry = (await buildRoster(ws)).find((e) => e.name === creator.name)!;
    await updateCreatorRecord(ws, entry, { tags: ["beauty"] });

    const res = await exportRoute(new Request(`http://localhost/api/creators/${entry.key}/export`, { headers: { cookie: kasia } }), ctx(entry.key));
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("attachment");
    const data = await res.json();
    expect(data.creator.name).toBe(creator.name);
    expect(data.teamNotes.tags).toEqual(["beauty"]);
    expect(data.campaigns).toHaveLength(1);
    expect(data.campaigns[0].conversation).toMatchObject({ status: expect.any(String), messages: expect.any(Array) });

    const stranger = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite("boss@agency.pl", null)).code });
    const foreign = await exportRoute(new Request("http://localhost/x", { headers: { cookie: `${SESSION_COOKIE}=${await createSession(stranger)}` } }), ctx(entry.key));
    expect(foreign.status).toBe(404);
  });

  it("erasure needs the owner and the creator's name, anonymises them and blocks contact for good", async () => {
    const { ws, run, boss, kasia } = await agency();
    const creator = run.creators[0];
    const entry = (await buildRoster(ws)).find((e) => e.name === creator.name)!;

    expect((await erase(kasia, entry.key, entry.name)).status).toBe(403);
    expect((await erase(boss, entry.key, "ktoś inny")).status).toBe(400);
    const res = await erase(boss, entry.key, entry.name);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ campaigns: 1 });

    const after = (await getRun(run.id))!;
    const blob = JSON.stringify(after);
    expect(blob).not.toContain(creator.name);
    expect(blob).not.toContain("Prywatny numer");
    for (const p of creator.profiles) expect(blob).not.toContain(p.url);
    const deal = after.outreach!.deals.find((d) => d.creatorId === creator.id)!;
    expect(deal).toMatchObject({ email: null, notes: [] });
    expect(deal.messages.every((m) => m.body === "[usunięte na prośbę osoby]")).toBe(true);
    expect((await buildRoster(ws)).some((e) => e.name === creator.name)).toBe(false);

    // Never proposed or contacted again, by name or profile.
    const memory = await brandMemory("https://lumi.pl", undefined, { workspaceId: ws });
    expect(isOptedOut(memory, { name: creator.name })).toBe(true);
    expect(isOptedOut(memory, { name: "Inna nazwa", profiles: creator.profiles })).toBe(true);
    const next = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws, clientId: run.clientId });
    await fillGaps(next.id);
    expect((await getRun(next.id))!.creators.some((c) => c.name === creator.name)).toBe(false);
  });
});

describe("retention", () => {
  it("drops never-contacted creators from long-inactive campaigns, once a day, without reviving them", async () => {
    const { run } = await agency();
    const old = new Date(Date.now() - 200 * 86_400_000).toISOString();
    await updateRun(run.id, (r) => (r.updatedAt = old), { touch: false });
    const contacted = run.outreach!.deals.map((d) => d.creatorId);
    expect(staleCreators((await getRun(run.id))!).length).toBe(run.creators.length - contacted.length);

    const removed = await retentionSweep();
    expect(removed).toBe(run.creators.length - contacted.length);
    const after = (await getRun(run.id))!;
    expect(after.creators.map((c) => c.id)).toEqual(contacted);
    expect(after.updatedAt).toBe(old);
    expect(await retentionSweep()).toBe(0);
  });

  it("leaves recent campaigns alone", async () => {
    const { run } = await agency();
    expect(staleCreators(run)).toEqual([]);
    process.env.RETENTION_DAYS = "0";
    expect(staleCreators(run, Date.now() + 1000).length).toBeGreaterThan(0);
  });
});

describe("deleting an agency", () => {
  it("removes only that agency's data and signs the owner out", async () => {
    const { ws, run, boss, kasia } = await agency();
    const other = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite("boss@agency.pl", null)).code });
    const otherClient = await createClient({ workspaceId: other.workspaceId!, name: "X", url: "https://x.pl" });
    const otherRun = await createNewRun({ url: "https://x.pl", brief: "", locale: "pl", workspaceId: other.workspaceId!, clientId: otherClient.id });

    const del = (cookie: string, confirm: string) =>
      deleteWorkspaceRoute(new Request("http://localhost/api/workspaces/current", { method: "DELETE", headers: { cookie, "Content-Type": "application/json" }, body: JSON.stringify({ confirm }) }));
    expect((await del(kasia, "Boss")).status).toBe(403);
    const name = (await getWorkspace(ws))!.name;
    expect((await del(boss, `${name}x`)).status).toBe(400);
    const res = await del(boss, name);
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toContain("Max-Age=0");

    expect(await getWorkspace(ws)).toBeNull();
    expect(await getRun(run.id)).toBeNull();
    expect(await listClients(ws)).toEqual([]);
    expect(await getUser("boss@agency.pl")).toBeNull();
    expect(await getUser("kasia@agency.pl")).toBeNull();

    expect(await getWorkspace(other.workspaceId!)).not.toBeNull();
    expect(await getRun(otherRun.id)).not.toBeNull();
    expect(await getUser("o@x.pl")).not.toBeNull();
  });
});

describe("operations", () => {
  it("health check and shared rate limits", async () => {
    const res = await healthRoute();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });

    const key = `t:${Math.random()}`;
    const results = [];
    for (let i = 0; i < 4; i++) results.push(await rateLimit(key, 3, 60_000));
    expect(results).toEqual([true, true, true, false]);
  });
});
