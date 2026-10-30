import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as portalGet, POST as portalPost } from "@/app/api/portal/[token]/route";
import { GET as invoiceGet } from "@/app/api/runs/[id]/deals/[dealId]/invoice/route";
import { GET as linkGet, POST as linkRotate } from "@/app/api/runs/[id]/deals/[dealId]/portal/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import type { PortalView } from "@/lib/portal";
import { resolvePortal } from "@/lib/portal";
import { getRun, updateRun } from "@/lib/store";
import { createClient } from "@/lib/workspace";

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-portal-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  // Long demo "days": simulated creators stay quiet, so only the portal moves things.
  process.env.NABLOKI_DEMO_DAY_MS = "600000";
  process.env.NABLOKI_DEMO_HOUR_MS = "1000";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
});

async function setup() {
  const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
  const ws = boss.workspaceId!;
  const client = await createClient({ workspaceId: ws, name: "Lumi", url: "https://lumi.pl" });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws, clientId: client.id });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  const base = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
  await startOutreach(run.id, run.creators.slice(0, 2).map((c) => c.id), { ...base, vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" } });
  // The first creator agreed to 1500 PLN; the second is still being contacted.
  await updateRun(run.id, (r) => {
    const d = r.outreach!.deals[0];
    Object.assign(d, { status: "agreed", email: "ola@example.com", agreedRate: { amount: 1500, currency: "PLN" }, messages: [] });
    r.outreach!.deals[1].email = "other@example.com";
  });
  const firstDeal = (await getRun(run.id))!.outreach!.deals[0].id;
  await applyAction(run.id, { action: "note", dealId: firstDeal, text: "TAJNA notatka zespołu" }, boss.email);
  await tick(run.id);
  const deal = (await getRun(run.id))!.outreach!.deals[0];
  const request = deal.messages.find((m) => m.kind === "details_request")!;
  const token = /\/portal\/([\w.-]+)/.exec(request.body)![1];
  const otherId = (await getRun(run.id))!.outreach!.deals[1].creatorId;
  const other = run.creators.find((c) => c.id === otherId)!;
  return { run: (await getRun(run.id))!, dealId: deal.id, token, cookie: `${SESSION_COOKIE}=${await createSession(boss)}`, other };
}

const ctx = (token: string) => ({ params: Promise.resolve({ token }) });
const view = async (token: string) => {
  const res = await portalGet(new Request(`http://localhost/api/portal/${token}`), ctx(token));
  return { status: res.status, body: (await res.json()) as PortalView };
};
const act = async (token: string, body: object) => {
  const res = await portalPost(new Request(`http://localhost/api/portal/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), ctx(token));
  return { status: res.status, body: await res.json() };
};
const dealOf = async (runId: string, dealId: string) => (await getRun(runId))!.outreach!.deals.find((d) => d.id === dealId)!;

describe("creator portal", () => {
  it("links come with the emails and only open this one collaboration", async () => {
    const { token, run, other } = await setup();
    expect(await resolvePortal(token)).toMatchObject({ runId: run.id });
    expect(await resolvePortal(`${token.slice(0, -1)}${token.endsWith("A") ? "B" : "A"}`)).toBeNull();
    expect((await view("nonsense")).status).toBe(404);

    const { status, body } = await view(token);
    expect(status).toBe(200);
    expect(body).toMatchObject({ creatorName: run.outreach!.deals[0].creatorName, fee: { amount: 1500, currency: "PLN" }, contract: { status: "preparing", text: null } });
    const raw = JSON.stringify(body);
    // Nothing internal, nothing about other creators.
    for (const secret of ["TAJNA", "rateLimits", "other@example.com", other.name, "escalation", "assignee"]) expect(raw).not.toContain(secret);
  });

  it("takes a collaboration from address to paid invoice, never showing unapproved drafts", async () => {
    const { token, run, dealId } = await setup();

    // 1. Address → shipping and a contract draft that only the agency sees.
    expect((await act(token, { type: "accept_contract", confirm: true })).status).toBe(409);
    const res = await act(token, { type: "details", address: "Ola Nowak\nul. Kwiatowa 5\n00-001 Warszawa", postingDate: "2026-12-01" });
    expect(res.status).toBe(200);
    await tick(run.id);
    let deal = await dealOf(run.id, dealId);
    expect(deal.production).toMatchObject({ address: expect.stringContaining("Kwiatowa"), postingDate: "2026-12-01", task: { kind: "approve_contract" } });
    expect(deal.messages.some((m) => m.kind === "portal" && m.direction === "in" && m.body.includes("Kwiatowa"))).toBe(true);
    expect((await view(token)).body.contract).toEqual({ status: "preparing", text: null });
    expect((await view(token)).body.addressLocked).toBe(true);
    expect((await act(token, { type: "details", address: "Inny adres 12345" })).status).toBe(409);

    // 2. The agency approves the contract; the email carries the portal link; the creator accepts in the portal.
    await applyAction(run.id, { action: "approve_contract", dealId }, "boss@agency.pl");
    deal = await dealOf(run.id, dealId);
    expect(deal.messages.find((m) => m.kind === "contract")!.body).toContain(`/portal/${token}`);
    expect((await view(token)).body.contract.status).toBe("sent");
    expect((await act(token, { type: "accept_contract", confirm: true })).status).toBe(200);
    await tick(run.id);
    let v = (await view(token)).body;
    expect(v.contract.status).toBe("accepted");
    expect(v.brief).toBeTruthy();
    expect(v.draft.status).toBe("waiting");

    // 3. A draft missing the disclosure gets changes; the next one is approved.
    const code = (await dealOf(run.id, dealId)).production!.discount!.code;
    await act(token, { type: "draft", text: `Mój szkic z kodem ${code}` });
    v = (await view(token)).body;
    // The feedback is only a draft until it's actually sent.
    expect(v.draft.status).toBe("submitted");
    expect((await act(token, { type: "draft", text: "druga wersja" })).status).toBe(409);
    await tick(run.id);
    v = (await view(token)).body;
    expect(v.draft.status).toBe("changes");
    expect(v.draft.feedback).toContain("#reklama");
    await act(token, { type: "draft", text: `Nowa wersja #reklama z kodem ${code}` });
    await tick(run.id);
    v = (await view(token)).body;
    expect(v.draft.status).toBe("approved");
    expect(v.canPublish).toBe(true);

    // 4. Post link, stats and invoice.
    expect((await act(token, { type: "published", url: "javascript:alert(1)" })).status).toBe(400);
    await act(token, { type: "published", url: "https://instagram.com/p/abc123" });
    await tick(run.id);
    deal = await dealOf(run.id, dealId);
    expect(deal.production!.stage).toBe("published");
    expect(deal.messages.find((m) => m.kind === "invoice_request")!.body).toContain(`/portal/${token}`);
    await act(token, { type: "stats", views: 48200, likes: 3100, comments: null });
    deal = await dealOf(run.id, dealId);
    expect(deal.production!.results!.snapshots.at(-1)).toMatchObject({ source: "creator", views: 48200, likes: 3100, comments: null });

    const pdf = Buffer.from("%PDF-1.4 invoice").toString("base64");
    expect((await act(token, { type: "invoice", note: null, file: { name: "FV 1/2026.pdf", type: "text/html", data: pdf } })).status).toBe(400);
    expect((await act(token, { type: "invoice", note: "FV 1/2026", file: { name: "FV 1/2026.pdf", type: "application/pdf", data: pdf } })).status).toBe(200);
    deal = await dealOf(run.id, dealId);
    // Paying is still a person's call.
    expect(deal.production!.task).toMatchObject({ kind: "pay_invoice" });
    expect(deal.production!.results!.invoice).toMatchObject({ status: "received", file: { name: "FV 1/2026.pdf", type: "application/pdf" } });
    expect((await act(token, { type: "invoice", note: "jeszcze raz", file: null })).status).toBe(409);
  });

  it("free-form messages land in the conversation and keep email threading intact", async () => {
    const { token, run, dealId } = await setup();
    expect((await act(token, { type: "message", text: "Czy mogę opublikować w weekend?" })).status).toBe(200);
    const deal = await dealOf(run.id, dealId);
    const msg = deal.messages.find((m) => m.kind === "portal")!;
    expect(msg).toMatchObject({ direction: "in", messageId: null, body: "Czy mogę opublikować w weekend?" });
  });

  it("the team gets the link, can replace it, and downloads the invoice; strangers can't", async () => {
    const { token, run, dealId, cookie } = await setup();
    const params = { params: Promise.resolve({ id: run.id, dealId }) };
    const res = await linkGet(new Request(`http://localhost/api/runs/${run.id}/deals/${dealId}/portal`, { headers: { cookie } }), params);
    expect(res.status).toBe(200);
    expect((await res.json()).url).toBe(`http://localhost/pl/portal/${token}`);

    const stranger = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite("boss@agency.pl", null)).code });
    const foreign = `${SESSION_COOKIE}=${await createSession(stranger)}`;
    expect((await linkGet(new Request("http://localhost/x", { headers: { cookie: foreign } }), params)).status).toBe(404);
    expect((await invoiceGet(new Request("http://localhost/x", { headers: { cookie: foreign } }), params)).status).toBe(404);

    const rotated = await (await linkRotate(new Request("http://localhost/x", { method: "POST", headers: { cookie } }), params)).json();
    expect(await resolvePortal(token)).toBeNull();
    expect((await view(rotated.url.split("/portal/")[1])).status).toBe(200);
  });
});
