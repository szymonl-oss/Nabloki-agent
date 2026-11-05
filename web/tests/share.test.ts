import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as getShareRoute } from "@/app/api/share/[token]/route";
import { POST as postFeedback } from "@/app/api/share/[token]/feedback/route";
import { GET as listSharesRoute } from "@/app/api/runs/[id]/shares/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { chatMessage, handleChat } from "@/lib/chat/handle";
import { tools, type ToolContext } from "@/lib/chat/tools";
import { kvGet, kvSet } from "@/lib/kv";
import { attentionItems } from "@/lib/notify";
import { tick } from "@/lib/outreach/runner";
import { createShare, hashToken, resolveShare, updateShare, type ShareLink } from "@/lib/share";
import { reportView, shareView } from "@/lib/share/view";
import { GET as reportRoute } from "@/app/api/runs/[id]/report/client/route";
import { getRun, updateRun } from "@/lib/store";
import { createWorkspace, getWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-share-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});

async function readyRun() {
  const ws = await createWorkspace("Agencja Testowa");
  const r = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws.id, clientId: "c1" });
  await fillGaps(r.id);
  return (await getRun(r.id))!;
}

const share = async (runId: string, workspaceId: string, showPrices = false) =>
  createShare({ runId, workspaceId, createdBy: "anna@agencja.pl", showPrices, showResults: true });

const ctxFor = (token: string) => ({ params: Promise.resolve({ token }) });

async function feedback(token: string, body: object) {
  return postFeedback(
    new Request(`http://localhost/api/share/${token}/feedback`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    ctxFor(token),
  );
}

async function say(runId: string, text: string) {
  await updateRun(runId, (r) => {
    r.chat = [...(r.chat ?? []), chatMessage("user", text)];
    r.chatBusy = true;
  });
  await handleChat(runId, "https://app.nabloki.test");
  return (await getRun(runId))!;
}

describe("share links", () => {
  it("stores only the token's hash and stops working when revoked or expired", async () => {
    const run = await readyRun();
    const { share: s, token } = await share(run.id, run.workspaceId!);
    expect(s.id).toBe(hashToken(token));
    const stored = await readFile(path.join(process.env.NABLOKI_DATA_DIR!, "shares.json"), "utf8");
    expect(stored).not.toContain(token);
    expect((await resolveShare(token))?.runId).toBe(run.id);
    expect(await resolveShare("not-a-real-token-at-all-123")).toBeNull();

    await updateShare(s.id, { revoked: true });
    expect(await resolveShare(token)).toBeNull();
    expect((await getShareRoute(new Request("http://localhost"), ctxFor(token))).status).toBe(404);

    const second = await share(run.id, run.workspaceId!);
    const stale = (await kvGet<ShareLink>("shares", second.share.id))!;
    await kvSet("shares", stale.id, { ...stale, expiresAt: new Date(Date.now() - 1000).toISOString() });
    expect(await resolveShare(second.token)).toBeNull();
  });

  it("shows the client the plan without emails, internal notes, rejected items or (by default) money", async () => {
    let run = await readyRun();
    const rejected = run.creators[0];
    const liked = run.creators.slice(1, 3).map((c) => c.id);
    await updateRun(run.id, (r) => {
      r.creators[0].vote = "down";
      r.creators[0].reason = "za drogi, nie mów klientowi";
      for (const c of r.creators) if (liked.includes(c.id)) c.vote = "up";
    });
    const ctx: ToolContext = { runId: run.id, locale: "pl", work: [], cards: [] };
    await tools.hand_over(ctx, { creators: "liked" });
    await tick(run.id); // finds the creators' contact emails
    run = (await getRun(run.id))!;
    const emails = run.outreach!.deals.map((d) => d.email).filter(Boolean);
    expect(emails.length).toBeGreaterThan(0);

    const { share: s } = await share(run.id, run.workspaceId!);
    const view = shareView(run, s, await getWorkspace(run.workspaceId!));
    const json = JSON.stringify(view);
    for (const e of emails) expect(json).not.toContain(e);
    expect(json).not.toContain(rejected.id);
    expect(json).not.toContain("nie mów klientowi");
    expect(json).not.toContain('"risks"');
    expect(json).not.toContain('"fitScore"');
    expect(view.agency.name).toBe("Agencja Testowa");
    expect(view.campaigns.every((c) => c.budget === null && c.creators.every((x) => x.rate === null))).toBe(true);

    const priced = shareView(run, { ...s, showPrices: true }, null);
    expect(priced.campaigns[0].budget).not.toBeNull();
  });

  it("records the client's vote and comment, only on items from their page", async () => {
    const run = await readyRun();
    const { token } = await share(run.id, run.workspaceId!);
    const campaign = run.campaigns[0];
    const res = await feedback(token, { kind: "campaign", id: campaign.id, vote: "down", comment: "Za mało świątecznie" });
    expect(res.status).toBe(200);
    const after = (await getRun(run.id))!;
    expect(after.campaigns[0].clientFeedback).toMatchObject({ vote: "down", comment: "Za mało świątecznie" });
    // The agency's own vote is untouched until it decides to apply the feedback.
    expect(after.campaigns[0].vote).toBeNull();
    expect(attentionItems(after).some((a) => a.key.startsWith("client:"))).toBe(true);

    expect((await feedback(token, { kind: "creator", id: "nope", vote: "up", comment: null })).status).toBe(404);
    await updateRun(run.id, (r) => (r.creators[0].vote = "down"));
    expect((await feedback(token, { kind: "creator", id: run.creators[0].id, vote: "up", comment: null })).status).toBe(404);
    expect((await feedback(token, { kind: "campaign", id: campaign.id, vote: "maybe" })).status).toBe(400);
    expect((await feedback("revoked-or-unknown-token-xyz", { kind: "campaign", id: campaign.id, vote: "up" })).status).toBe(404);
  });

  it("limits how often one page can post", async () => {
    const run = await readyRun();
    const { token } = await share(run.id, run.workspaceId!);
    const body = { kind: "campaign", id: run.campaigns[0].id, vote: "up", comment: null };
    let last = 200;
    for (let i = 0; i < 301 && last === 200; i++) last = (await feedback(token, body)).status;
    expect(last).toBe(429);
  });

  it("keeps the agency's link list behind sign-in", async () => {
    const run = await readyRun();
    const res = await listSharesRoute(new Request(`http://localhost/api/runs/${run.id}/shares`), { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(401);
  });
});

describe("client feedback in the chat", () => {
  it("'link dla klienta' creates a working link card", async () => {
    const run = await readyRun();
    const after = await say(run.id, "Wygeneruj link dla klienta");
    const card = after.chat!.at(-1)!.cards!.find((c) => c.kind === "link") as { url: string };
    expect(card.url).toMatch(/^https:\/\/app\.nabloki\.test\/pl\/share\/[A-Za-z0-9_-]+$/);
    const token = card.url.split("/").at(-1)!;
    expect((await resolveShare(token))?.showPrices).toBe(false);
  });

  it("'uwzględnij uwagi klienta' copies the client's votes and rebuilds what they rejected", async () => {
    const run = await readyRun();
    const { token } = await share(run.id, run.workspaceId!);
    const [good, bad] = run.campaigns;
    await feedback(token, { kind: "campaign", id: good.id, vote: "up", comment: null });
    await feedback(token, { kind: "campaign", id: bad.id, vote: "down", comment: "Bez dermatologów, bardziej lifestyle" });

    const after = await say(run.id, "Uwzględnij uwagi klienta");
    expect(after.round).toBe(2);
    expect(after.guidance.at(-1)!.text).toContain("Bez dermatologów, bardziej lifestyle");
    expect(after.campaigns.find((c) => c.id === good.id)).toMatchObject({ vote: "up", archived: false });
    expect(after.campaigns.find((c) => c.id === bad.id)!.archived).toBe(true);
    expect(after.clientFeedbackAppliedAt).toBeTruthy();
    expect(attentionItems(after).some((a) => a.key.startsWith("client:"))).toBe(false);

    // Nothing new since: the agent says so instead of starting another round.
    const again = await say(run.id, "Uwzględnij uwagi klienta");
    expect(again.round).toBe(2);
    expect(again.chat!.at(-1)!.text).toMatch(/nie zostawił nowych uwag/);
  });

  it("only 👍 from the client: votes copied, no new round", async () => {
    const run = await readyRun();
    const { token } = await share(run.id, run.workspaceId!);
    await feedback(token, { kind: "creator", id: run.creators[0].id, vote: "up", comment: null });
    const after = await say(run.id, "uwzględnij uwagi klienta");
    expect(after.round).toBe(1);
    expect(after.creators[0].vote).toBe("up");
  });

  it("'raport pdf' links to the client report", async () => {
    const run = await readyRun();
    const after = await say(run.id, "przygotuj raport PDF dla klienta");
    const card = after.chat!.at(-1)!.cards!.find((c) => c.kind === "link") as { url: string };
    // Back from the report lands on the results tab.
    expect(card.url).toBe(`https://app.nabloki.test/pl/app/${run.id}/report?from=results`);
  });
});

describe("client report", () => {
  it("leaves money out unless the agency asks for it, and never shows emails or internal notes", async () => {
    const run = await readyRun();
    await updateRun(run.id, (r) => {
      r.creators[0].vote = "down";
      r.creators[0].reason = "notatka wewnętrzna";
    });
    const fresh = (await getRun(run.id))!;
    const ws = await getWorkspace(fresh.workspaceId!);
    const plain = await reportView(fresh, ws, false);
    expect(plain.campaigns.every((c) => c.budget === null && c.creators.every((x) => x.rate === null))).toBe(true);
    expect(JSON.stringify(plain)).not.toContain("notatka wewnętrzna");
    expect((await reportView(fresh, ws, true)).campaigns[0].budget).not.toBeNull();
    expect(plain.agency.name).toBe("Agencja Testowa");
  });

  it("the agency report needs sign-in", async () => {
    const run = await readyRun();
    const res = await reportRoute(new Request(`http://localhost/api/runs/${run.id}/report/client`), { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(401);
  });
});
