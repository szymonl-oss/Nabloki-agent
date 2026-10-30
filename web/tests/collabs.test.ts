import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as collabsRoute } from "@/app/api/collabs/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { tools, type ToolContext } from "@/lib/chat/tools";
import { listCollaborations, phaseOf } from "@/lib/collabs";
import { buildRoster, updateCreatorRecord } from "@/lib/creators";
import { applyAction } from "@/lib/outreach/actions";
import type { Deal } from "@/lib/outreach/schemas";
import { getRun, updateRun } from "@/lib/store";
import { createClient, createWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-collabs-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});

async function campaign(workspaceId: string, clientId: string, url = "https://lumi.pl") {
  const r = await createNewRun({ url, brief: "", locale: "pl", workspaceId, clientId });
  await fillGaps(r.id);
  return (await getRun(r.id))!;
}

async function handOver(runId: string, count = 2) {
  const run = (await getRun(runId))!;
  await updateRun(runId, (r) => r.creators.slice(0, count).forEach((c) => (c.vote = "up")));
  const ctx: ToolContext = { runId, locale: "pl", work: [], cards: [] };
  await tools.hand_over(ctx, { creators: "liked" });
  return run;
}

const deal = (over: Partial<Deal>): Deal => ({ id: "d", creatorId: "c", campaignId: "k", creatorName: "X", tier: "micro", language: "pl", email: null, emailSource: null, status: "contacted", messages: [], followUpsSent: 0, lastOutboundAt: null, lastClassification: null, proposedRate: null, agreedRate: null, escalation: null, ...over });

describe("collaborations board", () => {
  it("puts each deal in the right phase", () => {
    expect(phaseOf(deal({ status: "contacted" }))).toBe("contact");
    expect(phaseOf(deal({ status: "replied" }))).toBe("negotiation");
    expect(phaseOf(deal({ status: "declined" }))).toBe("done");
    const production = { stage: "content", shipping: { status: "ordered", orderRef: null } } as unknown as Deal["production"];
    expect(phaseOf(deal({ status: "agreed", production }))).toBe("product");
    expect(phaseOf(deal({ status: "agreed", production: { ...production!, shipping: { status: "shipped", orderRef: null } } }))).toBe("content");
    expect(phaseOf(deal({ status: "agreed", production: { ...production!, stage: "approved" } }))).toBe("publication");
    expect(phaseOf(deal({ status: "agreed", production: { ...production!, stage: "published", results: { invoice: { status: "requested" } } } as never }))).toBe("settlement");
  });

  it("lists every client's collaborations of this agency only, with owner and notes", async () => {
    const ws = await createWorkspace("Agencja");
    const a = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    const b = await createClient({ workspaceId: ws.id, name: "Fit", url: "https://fit.pl" });
    const ra = await campaign(ws.id, a.id);
    const rb = await campaign(ws.id, b.id, "https://fit.pl");
    await handOver(ra.id);
    await handOver(rb.id, 1);
    const other = await createWorkspace("Inna");
    const oc = await createClient({ workspaceId: other.id, name: "X", url: "https://x.pl" });
    await handOver((await campaign(other.id, oc.id, "https://x.pl")).id);

    const dealId = (await getRun(ra.id))!.outreach!.deals[0].id;
    await applyAction(ra.id, { action: "assign", dealId, assignee: "kasia@agencja.pl" }, "boss@agencja.pl");
    await applyAction(ra.id, { action: "note", dealId, text: "Woli kontakt rano" }, "kasia@agencja.pl");

    const list = await listCollaborations(ws.id);
    expect(list).toHaveLength(3);
    expect(new Set(list.map((c) => c.clientName))).toEqual(new Set(["Lumi", "Fit"]));
    const mine = list.find((c) => c.id === dealId)!;
    expect(mine).toMatchObject({ assignee: "kasia@agencja.pl", notes: 1, phase: "contact" });

    const run = (await getRun(ra.id))!;
    const d = run.outreach!.deals.find((x) => x.id === dealId)!;
    expect(d.notes![0]).toMatchObject({ by: "kasia@agencja.pl", text: "Woli kontakt rano" });
    expect(run.outreach!.events.filter((e) => e.kind === "person_action" && e.dealId === dealId).map((e) => e.by)).toEqual(["boss@agencja.pl", "kasia@agencja.pl"]);
  });

  it("needs sign-in", async () => {
    expect((await collabsRoute(new Request("http://localhost/api/collabs"))).status).toBe(401);
  });
});

describe("creator database", () => {
  it("merges the same creator across clients and campaigns", async () => {
    const ws = await createWorkspace("Agencja");
    const a = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    const b = await createClient({ workspaceId: ws.id, name: "Fit", url: "https://fit.pl" });
    await campaign(ws.id, a.id);
    await campaign(ws.id, b.id, "https://fit.pl");
    const roster = await buildRoster(ws.id);
    const shared = roster.find((e) => e.clients.length === 2);
    expect(shared).toBeTruthy();
    expect(shared!.appearances.length).toBeGreaterThanOrEqual(2);
    expect(new Set(roster.map((e) => e.key)).size).toBe(roster.length);
  });

  it("the blacklist keeps a creator out of new plans and out of outreach", async () => {
    const ws = await createWorkspace("Agencja");
    const a = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    const first = await campaign(ws.id, a.id);
    const banned = (await buildRoster(ws.id)).find((e) => e.name === first.creators[0].name)!;
    await updateCreatorRecord(ws.id, banned, { blacklisted: true, blacklistReason: "nie dotrzymuje terminów" });

    // Outreach in the existing campaign skips them.
    await updateRun(first.id, (r) => (r.creators[0].vote = "up"));
    await tools.hand_over({ runId: first.id, locale: "pl", work: [], cards: [] }, { creators: [first.creators[0].name] });
    expect((await getRun(first.id))!.outreach?.deals ?? []).toHaveLength(0);

    // A new campaign never proposes them.
    const next = await campaign(ws.id, a.id);
    expect(next.creators.some((c) => c.name === banned.name)).toBe(false);
  });

  it("'czy pracowaliśmy z …' answers from the database", async () => {
    const ws = await createWorkspace("Agencja");
    const a = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
    const run = await campaign(ws.id, a.id);
    const name = run.creators[0].name;
    const ctx: ToolContext = { runId: run.id, locale: "pl", work: [], cards: [] };
    const reply = await tools.find_creator(ctx, { name: name.split(" ")[0] + " " + name.split(" ")[1] });
    expect(reply).toContain(name);
    expect(ctx.cards[0]).toMatchObject({ kind: "link" });
  });
});
