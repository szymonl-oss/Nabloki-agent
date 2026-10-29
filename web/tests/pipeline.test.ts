import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps, prepareRound, RoundError, setEngineForTests } from "@/lib/agent/pipeline";
import { demoEngine } from "@/lib/agent/demo-engine";
import { AgentError, type Engine } from "@/lib/agent/engine";
import { getRun, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  setEngineForTests(null);
});
afterAll(() => setEngineForTests(null));

async function freshRun() {
  const run = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
  await fillGaps(run.id);
  return (await getRun(run.id))!;
}

describe("first round", () => {
  it("builds brand, 4 campaigns and creators for each", async () => {
    const run = await freshRun();
    expect(run.status).toBe("review");
    expect(run.brand?.name).toBe("Lumi Skin");
    expect(run.campaigns).toHaveLength(4);
    for (const c of run.campaigns) {
      expect(run.creators.filter((x) => x.campaignId === c.id).length).toBeGreaterThan(0);
      expect(c.creatorsWanted).toBe(0);
    }
    // creators are unique across campaigns
    const names = run.creators.map((c) => c.name);
    expect(new Set(names).size).toBe(names.length);
    expect(run.events.some((e) => e.kind === "brand_done")).toBe(true);
  });
});

describe("rounds", () => {
  it("'more' keeps liked items, archives disliked ones and adds new ones", async () => {
    const run = await freshRun();
    const [liked, disliked] = run.campaigns;
    const likedCreator = run.creators.find((c) => c.campaignId === liked.id)!;
    await updateRun(run.id, (r) => {
      r.campaigns.find((c) => c.id === liked.id)!.vote = "up";
      r.campaigns.find((c) => c.id === disliked.id)!.vote = "down";
      r.creators.find((c) => c.id === likedCreator.id)!.vote = "up";
    });

    const work = await prepareRound(run.id, { mode: "more" });
    await work();
    const after = (await getRun(run.id))!;

    expect(after.status).toBe("review");
    expect(after.round).toBe(2);
    expect(after.campaigns.find((c) => c.id === disliked.id)!.archived).toBe(true);
    expect(after.campaigns.find((c) => c.id === liked.id)!.archived).toBe(false);
    expect(after.campaigns.filter((c) => c.round === 2)).toHaveLength(2);
    const likedCreators = after.creators.filter((c) => c.campaignId === liked.id && !c.archived);
    expect(likedCreators.length).toBeGreaterThan(run.creators.filter((c) => c.campaignId === liked.id).length - 1);
    expect(after.creators.find((c) => c.id === likedCreator.id)!.archived).toBe(false);
  });

  it("'more' with nothing liked is refused", async () => {
    const run = await freshRun();
    await expect(prepareRound(run.id, { mode: "more" })).rejects.toThrow(RoundError);
  });

  it("'nothing fits' asks questions, answers rebuild everything that wasn't liked", async () => {
    const run = await freshRun();
    await updateRun(run.id, (r) => r.campaigns.forEach((c) => (c.vote = "down")));

    await (await prepareRound(run.id, { mode: "nothing_fits" }))();
    const asking = (await getRun(run.id))!;
    expect(asking.status).toBe("questions");
    expect(asking.questions!.items.length).toBeGreaterThanOrEqual(3);

    const answers = asking.questions!.items.map((q) => ({ questionId: q.id, answer: "Sprzedaż przed świętami" }));
    await (await prepareRound(run.id, { mode: "answers", answers }))();
    const rebuilt = (await getRun(run.id))!;

    expect(rebuilt.status).toBe("review");
    expect(rebuilt.questions).toBeNull();
    expect(rebuilt.guidance.at(-1)?.text).toContain("Sprzedaż przed świętami");
    expect(rebuilt.campaigns.filter((c) => !c.archived).every((c) => c.round === 2)).toBe(true);
    expect(rebuilt.creators.filter((c) => !c.archived).length).toBeGreaterThan(0);
  });

  it("a correction updates the brand and rebuilds", async () => {
    const run = await freshRun();
    await (await prepareRound(run.id, { mode: "correction", correction: "Celujemy w 35+." }))();
    const after = (await getRun(run.id))!;
    expect(after.brand!.summary).toContain("Celujemy w 35+.");
    expect(after.guidance.some((g) => g.kind === "correction")).toBe(true);
    expect(after.round).toBe(2);
    expect(after.status).toBe("review");
  });

  it("rejects a new round while the agent is working", async () => {
    const run = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
    await updateRun(run.id, (r) => (r.status = "creators"));
    await expect(prepareRound(run.id, { mode: "nothing_fits" })).rejects.toThrow("busy");
  });
});

describe("failures", () => {
  it("marks the run as failed and resumes from the failed step on retry", async () => {
    let fail = true;
    const flaky: Engine = {
      ...demoEngine,
      async generateCampaigns(ctx, emit) {
        if (fail) throw new AgentError("refusal");
        return demoEngine.generateCampaigns(ctx, emit);
      },
    };
    setEngineForTests(flaky);
    const run = await createNewRun({ url: "https://example.com", brief: "", locale: "en" });
    await fillGaps(run.id);
    const failed = (await getRun(run.id))!;
    expect(failed.status).toBe("error");
    expect(failed.error).toBe("refusal");
    expect(failed.brand).not.toBeNull(); // brand step is kept

    fail = false;
    await (await prepareRound(run.id, { mode: "retry" }))();
    const ok = (await getRun(run.id))!;
    expect(ok.status).toBe("review");
    expect(ok.campaigns).toHaveLength(4);
  });
});
