import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { budgetFor, capacity } from "@/lib/capacity";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach, tick } from "@/lib/outreach/runner";
import { getRun } from "@/lib/store";
import { createWorkspace, updateWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-cap-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});

async function campaign(workspaceId: string, creators: number) {
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, run.creators.slice(0, creators).map((c) => c.id), defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
  return run.id;
}
const started = async (runId: string) => (await getRun(runId))!.outreach!.deals.filter((d) => d.status !== "finding_contact").length;

describe("the person's time budget", () => {
  it("defaults to 20 min for a brand and 60 for an agency; a full day starts nothing new", async () => {
    expect(budgetFor({ kind: "brand" })).toBe(20);
    expect(budgetFor({ kind: "agency" })).toBe(60);
    expect(budgetFor({ kind: "brand", timeBudgetMin: 45 })).toBe(45);
    const idle = capacity([], { kind: "brand" });
    expect(idle).toMatchObject({ budgetMin: 20, loadMin: 0, newContactsToday: 13, sustainablePerDay: 13 });
  });

  it("the agent starts only as many conversations as fit; the rest wait, and campaigns share the day", async () => {
    const ws = await createWorkspace("Lumi", { kind: "brand" });
    await updateWorkspace(ws.id, { timeBudgetMin: 6 }); // 6 min / 1.5 min per conversation = 4 a day
    const a = await campaign(ws.id, 8);
    for (let i = 0; i < 5; i++) await tick(a);
    expect(await started(a)).toBeLessThanOrEqual(4);
    expect(await started(a)).toBeGreaterThan(0);
    const queued = (await getRun(a))!.outreach!.deals.filter((d) => d.status === "finding_contact");
    expect(queued.length).toBeGreaterThan(0);
    expect(queued.every((d) => d.waitingForSlot)).toBe(true);

    // A second campaign of the same account gets no extra day: the limit is shared.
    const b = await campaign(ws.id, 6);
    for (let i = 0; i < 5; i++) await tick(b);
    expect((await started(a)) + (await started(b))).toBeLessThanOrEqual(4);
    const cap = capacity([(await getRun(a))!, (await getRun(b))!], { kind: "brand", timeBudgetMin: 6 });
    expect(cap.queued).toBeGreaterThan(0);
  });
});
