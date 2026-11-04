import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mails: { to: string; subject: string; text: string; replyTo?: string | null; fromName: string }[] = [];
vi.mock("@/lib/outreach/mailer", async (original) => ({
  ...(await original<typeof import("@/lib/outreach/mailer")>()),
  mailerConfigured: () => true,
  sendMail: async (m: (typeof mails)[number]) => {
    mails.push(m);
    return { messageId: `<${mails.length}@test>` };
  },
}));

const { createNewRun, fillGaps } = await import("@/lib/agent/pipeline");
const { register } = await import("@/lib/auth");
const { defaultSettings } = await import("@/lib/outreach/policy");
const { startOutreach, tick } = await import("@/lib/outreach/runner");
const { dueClients, sendWeeklyReports } = await import("@/lib/reports/weekly");
const { getRun, updateRun, listRunsByWorkspace } = await import("@/lib/store");
const { createClient, getClient, getWorkspace, isAway, listClients, updateClient, updateWorkspace } = await import("@/lib/workspace");

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-agency-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agencja.pl";
  mails.length = 0;
});

async function agencyCampaign() {
  const boss = await register({ email: "boss@agencja.pl", password: "correct horse battery", name: "Boss", invite: null });
  const client = await createClient({ workspaceId: boss.workspaceId!, name: "Pizzeria Roma", url: "https://roma.pl" });
  const created = await createNewRun({ url: "https://roma.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId!, clientId: client.id });
  await fillGaps(created.id);
  return { boss, client, run: (await getRun(created.id))! };
}

describe("the agency's client approves creators first", () => {
  it("only creators with the client's 👍 can be contacted", async () => {
    const { client, run } = await agencyCampaign();
    await updateClient(client.id, { requireClientCreatorApproval: true });
    const settings = defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" });
    await expect(startOutreach(run.id, [run.creators[0].id], settings)).rejects.toThrow("client_approval_missing");
    await updateRun(run.id, (r) => {
      r.creators[0].clientFeedback = { vote: "up", comment: null, at: new Date().toISOString() };
    });
    await expect(startOutreach(run.id, [run.creators[0].id, run.creators[1].id], settings)).rejects.toThrow("client_approval_missing");
    const started = await startOutreach(run.id, [run.creators[0].id], settings);
    expect(started.outreach!.deals).toHaveLength(1);
  });
});

describe("away mode", () => {
  it("no new conversations while away; they start once the person is back", async () => {
    const { boss, run } = await agencyCampaign();
    const until = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await updateWorkspace(boss.workspaceId!, { away: { until, since: new Date().toISOString() } });
    expect(isAway(await getWorkspace(boss.workspaceId!))).toBe(true);
    await startOutreach(run.id, [run.creators[0].id], { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
    await tick(run.id);
    let deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.status).toBe("finding_contact");
    expect(deal.messages).toHaveLength(0);

    await updateWorkspace(boss.workspaceId!, { away: null });
    await tick(run.id);
    deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.messages.length).toBeGreaterThan(0);
  });

  it("a past date is not away", () => {
    expect(isAway({ away: { until: "2020-01-01", since: "2019-12-20T00:00:00Z" } })).toBe(false);
    expect(isAway({ away: null })).toBe(false);
  });
});

describe("weekly client reports", () => {
  it("the client's report never shows what creators were paid", async () => {
    const { weeklyText } = await import("@/lib/reports/weekly");
    const { run } = await agencyCampaign();
    await startOutreach(run.id, [run.creators[0].id], defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
    await updateRun(run.id, (r) => {
      const d = r.outreach!.deals[0];
      d.status = "agreed";
      d.agreedRate = { amount: 1500, currency: "PLN" } as typeof d.agreedRate;
      d.production = { stage: "published", results: { publishedAt: "", snapshots: [{ at: "", source: "shopify", views: null, likes: null, comments: null, orders: 9, revenue: 2700, currency: "PLN" }], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "not_needed", amount: null, currency: null }, rating: null, nextOfferDrafted: false }, reviews: [], task: null } as never;
    });
    const mail = weeklyText({ client: "Roma", agency: "Fala", locale: "pl", campaigns: [{ run: (await getRun(run.id))!, link: "https://x/pl/share/t" }] });
    expect(mail.text).toMatch(/9 zamówień, 2700\szł sprzedaży\./);
    expect(mail.text).not.toMatch(/1500|za \d|zwrot/);
  });

  it("one click sends each client a short report with a results link; due again in a week", async () => {
    const { boss, client, run } = await agencyCampaign();
    await startOutreach(run.id, [run.creators[0].id], defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
    expect(dueClients(await listClients(boss.workspaceId!), await listRunsByWorkspace(boss.workspaceId!))).toEqual([]); // no address yet
    await updateClient(client.id, { reportEmail: "marketing@roma.pl" });
    expect(dueClients(await listClients(boss.workspaceId!), await listRunsByWorkspace(boss.workspaceId!))).toMatchObject([{ name: "Pizzeria Roma", email: "marketing@roma.pl" }]);

    const ws = (await getWorkspace(boss.workspaceId!))!;
    expect(await sendWeeklyReports(ws, boss, "pl")).toBe(1);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ to: "marketing@roma.pl", replyTo: "boss@agencja.pl", subject: "Pizzeria Roma: raport tygodniowy kampanii" });
    expect(mails[0].text).toMatch(/Rozmowy: 1 twórców w rozmowach[\s\S]*Szczegóły i wyniki: http\S+\/pl\/share\/[\w-]+/);
    expect(mails[0].text).not.toMatch(/zł/); // no fees in the client's email
    expect((await getClient(client.id))!.lastWeeklyReportAt).toBeTruthy();
    expect(await sendWeeklyReports(ws, boss, "pl")).toBe(0);
  });
});
