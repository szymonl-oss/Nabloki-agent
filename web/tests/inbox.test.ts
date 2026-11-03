import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as inboxRoute } from "@/app/api/inbox/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createInvite, createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { saveConnection } from "@/lib/integrations";
import { targetsFor } from "@/lib/notify";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun } from "@/lib/store";

const pw = "correct horse battery";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-inbox-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "600000";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
  delete process.env.NABLOKI_OPEN_SIGNUP;
  delete process.env.SLACK_WEBHOOK_URL;
  delete process.env.NOTIFY_EMAIL;
});

async function agencyWithApprovals() {
  const boss = await register({ email: "boss@agency.pl", password: pw, name: "Boss", invite: null });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, 2).map((c) => c.id), {
    ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }),
    autonomy: { first: "approve", followUp: "approve", reply: "approve" },
  });
  await tick(run.id);
  return { boss, runId: run.id, cookie: `${SESSION_COOKIE}=${await createSession(boss)}` };
}

describe("decisions inbox", () => {
  it("lists what waits for a person across campaigns, with the message to approve", async () => {
    const { runId, cookie } = await agencyWithApprovals();
    const { items } = await (await inboxRoute(new Request("http://localhost/api/inbox", { headers: { cookie } }))).json();
    expect(items.length).toBe(2);
    expect(items[0]).toMatchObject({ runId, brand: "Lumi Skin", kind: "message", body: expect.stringContaining("Lumi") });
    expect(items[0].options.map((o: { id: string }) => o.id)).toEqual(["approve", "cancel"]);

    // Another agency sees none of it.
    const other = await register({ email: "o@x.pl", password: pw, name: "O", invite: (await createInvite("boss@agency.pl", null)).code });
    const theirs = await (await inboxRoute(new Request("http://localhost/api/inbox", { headers: { cookie: `${SESSION_COOKIE}=${await createSession(other)}` } }))).json();
    expect(theirs.items).toEqual([]);
  });
});

describe("who gets notified", () => {
  it("the agency's own settings first; then the installation's (invite-only) or the owner's email", async () => {
    const { boss } = await agencyWithApprovals();
    const ws = boss.workspaceId!;
    expect(await targetsFor(ws)).toEqual({ slack: null, email: "boss@agency.pl", slackApp: false });

    process.env.NOTIFY_EMAIL = "ops@installation.pl";
    expect((await targetsFor(ws)).email).toBe("ops@installation.pl");
    // With open sign-up the installation's address never receives other companies' campaigns.
    process.env.NABLOKI_OPEN_SIGNUP = "1";
    expect((await targetsFor(ws)).email).toBe("boss@agency.pl");

    await saveConnection({ workspaceId: ws, clientId: null, kind: "notify", provider: "slack", label: "Slack", secret: { slackWebhook: null, email: "team@agency.pl" } });
    expect((await targetsFor(ws)).email).toBe("team@agency.pl");
  });
});
