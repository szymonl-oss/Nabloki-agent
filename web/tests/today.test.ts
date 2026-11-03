import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { GET as todayRoute } from "@/app/api/today/route";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { createSession, register, SESSION_COOKIE } from "@/lib/auth";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";
import { agentDidLines, campaignProgress, demoGuide } from "@/lib/today";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-today-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
  process.env.NABLOKI_SECRET_KEY = "test-secret-key-0123456789";
});

describe("Today", () => {
  it("what waits (with time), what the agent did in the last day, where each campaign is", async () => {
    const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
    const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: boss.workspaceId! });
    await fillGaps(created.id);
    let run = (await getRun(created.id))!;
    expect(campaignProgress(run, "pl")).toMatchObject({ step: 1, sentence: expect.stringMatching(/^Plan: /) });

    await startOutreach(run.id, run.creators.filter((c) => c.name.length % 5 !== 0).slice(0, 2).map((c) => c.id), defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
    await tick(run.id);
    run = (await getRun(run.id))!;
    expect(campaignProgress(run, "pl")).toMatchObject({ step: 2, sentence: "Rozmowy: 2 twórców w rozmowach, 0 dogadanych." });

    await updateRun(run.id, (r) => {
      r.outreach!.events.push({ kind: "sent", at: new Date().toISOString() }, { kind: "sent", at: new Date().toISOString() }, { kind: "published", at: new Date().toISOString() });
      r.outreach!.events.push({ kind: "sent", at: new Date(Date.now() - 3 * 86_400_000).toISOString() });
    });
    expect(agentDidLines([(await getRun(run.id))!], "pl")).toEqual(expect.arrayContaining(["Wysłał 2 wiadomości do twórców", "1 publikacja na profilach twórców"]));

    const cookie = `${SESSION_COOKIE}=${await createSession(boss)}`;
    const day = await (await todayRoute(new Request("http://localhost/api/today?locale=pl", { headers: { cookie } }))).json();
    expect(day.waiting).toMatchObject({ count: 2, minutes: expect.any(Number), top: [expect.objectContaining({ summary: expect.stringMatching(/^Pierwszy mail do /) }), expect.anything()] });
    expect(day.campaigns[0]).toMatchObject({ step: 2 });

    // The guided demo knows where the person is: planned and handed over, next approve the first emails.
    expect(day.guide.next).toBe("approve");
    expect(demoGuide([(await getRun(run.id))!], null).steps.map((s) => s.done)).toEqual([true, true, false, false, false]);
  });
});
