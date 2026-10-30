import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { POST as contentRoute } from "@/app/api/share/[token]/content/route";
import { GET as feedRoute } from "@/app/api/calendar/feed/[token]/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { register } from "@/lib/auth";
import { eventsOf } from "@/lib/calendar";
import { digestLines } from "@/lib/calendar/digest";
import { newFeedToken, resolveFeed } from "@/lib/calendar/feed";
import { toIcs } from "@/lib/calendar/ics";
import { tools } from "@/lib/chat/tools";
import { applyAction } from "@/lib/outreach/actions";
import type { Production } from "@/lib/production/schemas";
import { clientApprovalRequired } from "@/lib/production/clientReview";
import { createShare } from "@/lib/share";
import { shareView } from "@/lib/share/view";
import { getRun, updateRun } from "@/lib/store";
import { createClient, createWorkspace, updateClient } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-content-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
});

const production = (over: Partial<Production> = {}): Production => ({
  stage: "content",
  address: "ul. Testowa 1",
  postingDate: null,
  contract: { text: "", status: "accepted" },
  shipping: { status: "shipped", orderRef: null },
  discount: null,
  brief: { text: "brief", sentAt: new Date().toISOString() },
  draftDueAt: null,
  publishDueAt: null,
  remindersSent: 0,
  reviews: [{ id: "r1", at: new Date().toISOString(), submission: "Szkic: https://drive.example.com/film-1", verdict: "escalate", issues: [], feedback: "" }],
  publishedUrl: null,
  task: { kind: "review_content", note: "" },
  ...over,
});

/** A campaign with one agreed creator whose draft is waiting for review. */
async function draftWaiting() {
  const ws = await createWorkspace("Agencja");
  const client = await createClient({ workspaceId: ws.id, name: "Lumi", url: "https://lumi.pl" });
  const r = await createNewRun({ url: client.url, brief: "", locale: "pl", workspaceId: ws.id, clientId: client.id });
  await fillGaps(r.id);
  await updateRun(r.id, (x) => (x.creators[0].vote = "up"));
  await tools.hand_over({ runId: r.id, locale: "pl", work: [], cards: [] }, { creators: "liked" });
  await updateRun(r.id, (x) => {
    const d = x.outreach!.deals[0];
    d.status = "agreed";
    d.email = "ola@creator.pl";
    d.production = production();
  });
  return { ws, client, run: (await getRun(r.id))! };
}

const post = (token: string, body: object) =>
  contentRoute(new Request(`http://localhost/api/share/${token}/content`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), { params: Promise.resolve({ token }) });

describe("client approves content", () => {
  it("an approved draft waits for the client; the creator hears back only after the client approves", async () => {
    const { ws, client, run } = await draftWaiting();
    await updateClient(client.id, { requireClientContentApproval: true });
    expect(await clientApprovalRequired(run)).toBe(true);
    const dealId = run.outreach!.deals[0].id;
    const before = run.outreach!.deals[0].messages.length;

    await applyAction(run.id, { action: "approve_content", dealId }, "boss@agency.pl", { clientApproval: true });
    let deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.messages).toHaveLength(before);
    expect(deal.production!.clientReview).toMatchObject({ status: "pending", submission: "Szkic: https://drive.example.com/film-1" });
    expect(deal.production!.stage).toBe("content");

    const { share, token } = await createShare({ runId: run.id, workspaceId: ws.id, createdBy: "boss@agency.pl", showPrices: false, showResults: true });
    const view = shareView((await getRun(run.id))!, share, null);
    expect(view.contentReviews).toHaveLength(1);
    expect(JSON.stringify(view)).not.toContain("ola@creator.pl");

    expect((await post(token, { dealId, decision: "approve" })).status).toBe(200);
    deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.production!.stage).toBe("approved");
    expect(deal.production!.clientReview!.status).toBe("approved");
    expect(deal.messages).toHaveLength(before + 1);
    expect(deal.messages.at(-1)!.body).toContain("zatwierdzamy");
    // Decided once: a second click changes nothing.
    expect((await post(token, { dealId, decision: "changes", comment: "jednak nie" })).status).toBe(409);
  });

  it("the client's changes become a draft the agency approves before it reaches the creator", async () => {
    const { ws, client, run } = await draftWaiting();
    await updateClient(client.id, { requireClientContentApproval: true });
    const dealId = run.outreach!.deals[0].id;
    await applyAction(run.id, { action: "approve_content", dealId }, "boss@agency.pl", { clientApproval: true });
    const { token } = await createShare({ runId: run.id, workspaceId: ws.id, createdBy: "boss@agency.pl", showPrices: false, showResults: true });

    expect((await post(token, { dealId, decision: "changes" })).status).toBe(400);
    expect((await post(token, { dealId, decision: "changes", comment: "Pokaż produkt w pierwszych 3 sekundach" })).status).toBe(200);
    const deal = (await getRun(run.id))!.outreach!.deals[0];
    const last = deal.messages.at(-1)!;
    expect(last.status).toBe("awaiting_approval");
    expect(last.body).toContain("Pokaż produkt w pierwszych 3 sekundach");
    expect(deal.production!.stage).toBe("content");
  });

  it("without the client setting, approval goes straight to the creator as before", async () => {
    const { run } = await draftWaiting();
    const dealId = run.outreach!.deals[0].id;
    await applyAction(run.id, { action: "approve_content", dealId }, "boss@agency.pl", { clientApproval: await clientApprovalRequired(run) });
    const deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.production!.stage).toBe("approved");
    expect(deal.production!.clientReview ?? null).toBeNull();
  });
});

describe("calendar", () => {
  it("collects deadlines, posts and results checks, marking what's late", async () => {
    const { run } = await draftWaiting();
    const now = Date.parse("2026-11-10T12:00:00Z");
    await updateRun(run.id, (x) => {
      x.outreach!.deals[0].production = production({ draftDueAt: "2026-11-08T10:00:00Z", postingDate: "2026-11-20" });
    });
    let events = eventsOf((await getRun(run.id))!, "Lumi", now);
    expect(events.find((e) => e.kind === "draft_due")).toMatchObject({ overdue: true, done: false, clientName: "Lumi" });
    expect(events.find((e) => e.kind === "posting")).toMatchObject({ allDay: true, date: "2026-11-20T00:00:00.000Z", overdue: false });

    await updateRun(run.id, (x) => {
      x.outreach!.deals[0].production = production({
        stage: "published",
        draftDueAt: "2026-11-08T10:00:00Z",
        results: { publishedAt: "2026-11-01T09:00:00Z", snapshots: [], checkpointsDone: [1, 7], statsRequestedAt: null, invoice: { status: "requested", amount: null, currency: null }, rating: null, nextOfferDrafted: false },
      });
    });
    events = eventsOf((await getRun(run.id))!, "Lumi", now);
    expect(events.find((e) => e.kind === "draft_due")!.done).toBe(true);
    const checks = events.filter((e) => e.kind === "checkpoint");
    expect(checks.map((e) => [e.day, e.done])).toEqual([
      [1, true],
      [7, true],
      [30, false],
    ]);

    const lines = digestLines(events.concat([{ ...events[0], id: "x", kind: "posting", done: false, overdue: false, date: "2026-11-11T00:00:00.000Z", allDay: true }]), new Date(now), "pl");
    expect(lines.some((l) => l.startsWith("Jutro: planowana publikacja"))).toBe(true);
  });

  it("exports a valid iCalendar feed behind a private, revocable token", async () => {
    const ics = toIcs(
      [{ id: "d1:draft_due", date: "2026-11-08T10:00:00.000Z", allDay: false, kind: "draft_due", creatorName: "Ola", clientId: null, clientName: "Lumi, PL", campaignName: "Filtr; to nie wakacje", runId: "r", dealId: "d1", assignee: null, done: false, overdue: false }],
      { name: "Nabloki", title: (e) => `Szkic: ${e.creatorName} — bardzo długi tytuł wydarzenia, który musi zostać złamany zgodnie z RFC 5545`, url: () => "https://app.test/x", now: new Date("2026-11-01T00:00:00Z") },
    );
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).toContain("DTSTART:20261108T100000Z");
    expect(ics.replace(/\r\n /g, "")).toContain("Lumi\\, PL · Filtr\\; to nie wakacje");
    expect(ics.split("\r\n").every((l) => Buffer.byteLength(l, "utf8") <= 75)).toBe(true);

    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    const first = await newFeedToken(boss.email, boss.workspaceId!);
    expect(await resolveFeed(first)).toMatchObject({ email: "boss@agency.pl" });
    const res = await feedRoute(new Request(`http://localhost/api/calendar/feed/${first}`), { params: Promise.resolve({ token: first }) });
    expect(res.headers.get("content-type")).toContain("text/calendar");
    const second = await newFeedToken(boss.email, boss.workspaceId!);
    expect(await resolveFeed(first)).toBeNull();
    expect(await resolveFeed(second)).not.toBeNull();
    expect((await feedRoute(new Request("http://localhost/x"), { params: Promise.resolve({ token: first }) })).status).toBe(404);
  });
});
