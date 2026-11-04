import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { deadComments, followerJump } from "@/lib/agent/socialMetrics";
import type { SocialPost } from "@/lib/agent/apidirect";
import { register } from "@/lib/auth";
import { buildRoster, resultScore } from "@/lib/creators";
import { decisionsFor } from "@/lib/decisions";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import type { Production } from "@/lib/production/schemas";
import { getRun, listRunsByWorkspace, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-learn-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.ADMIN_EMAIL = "boss@agency.pl";
});

const post = (likes: number, comments: number) => ({ likes, comments }) as SocialPost;

describe("suspicious accounts", () => {
  it("many likes and no comments, post after post", () => {
    expect(deadComments([post(5000, 2), post(4000, 1), post(6000, 0), post(5500, 3)], "Instagram", true)).toEqual([expect.stringMatching(/prawie brak komentarzy/)]);
    expect(deadComments([post(5000, 80), post(4000, 60), post(6000, 90), post(5500, 70)], "Instagram", true)).toEqual([]);
    expect(deadComments([post(5000, 0)], "Instagram", true)).toEqual([]); // too few posts to judge
  });

  it("a sudden jump in followers since an earlier check", () => {
    const now = Date.parse("2026-11-04T12:00:00Z");
    const ago = (d: number) => new Date(now - d * 86_400_000).toISOString();
    expect(followerJump([{ at: ago(20), followers: 20_000 }], 34_000, "TikTok", true, now)).toEqual([expect.stringMatching(/\+70% w 20 dni/)]);
    expect(followerJump([{ at: ago(20), followers: 20_000 }], 23_000, "TikTok", true, now)).toEqual([]); // normal growth
    expect(followerJump([{ at: ago(2), followers: 2_000 }], 9_000, "TikTok", true, now)).toEqual([]); // too recent to compare
  });
});

const results = (orders: number, revenue: number, views: number, label: "ambassador" | "one_off" | "no_repeat") => ({
  publishedAt: new Date().toISOString(),
  snapshots: [
    { at: new Date().toISOString(), source: "instagram", views, likes: null, comments: null, orders: null, revenue: null, currency: null },
    { at: new Date().toISOString(), source: "shopify", views: null, likes: null, comments: null, orders, revenue, currency: "PLN" },
  ],
  checkpointsDone: [1, 7, 30],
  statsRequestedAt: null,
  invoice: { status: "not_needed", amount: null, currency: null },
  rating: { score: 50, label, reasons: [] },
  nextOfferDrafted: false,
});

async function finishedCampaign() {
  const boss = await register({ email: "boss@agency.pl", password: "correct horse battery", name: "Boss", invite: null });
  const created = await createNewRun({ url: "https://lumi.pl", brief: "Kampania jesienna", locale: "pl", workspaceId: boss.workspaceId! });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, run.creators.slice(0, 3).map((c) => c.id), defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
  const plan = [
    [1000, 30, 6000, 50_000, "ambassador"],
    [1000, 4, 600, 9_000, "no_repeat"],
    [800, 12, 2400, 30_000, "one_off"],
  ] as const;
  await updateRun(run.id, (r) => {
    r.outreach!.deals.forEach((d, i) => {
      const [fee, orders, revenue, views, label] = plan[i];
      d.status = "agreed";
      d.agreedRate = { amount: fee, currency: "PLN" } as typeof d.agreedRate;
      d.production = { stage: "published", address: null, postingDate: null, contract: null, shipping: { status: "not_needed" }, discount: null, brief: null, draftDueAt: null, publishDueAt: null, remindersSent: 0, reviews: [], publishedUrl: `https://instagram.com/p/${i}`, task: null, results: results(orders, revenue, views, label) } as unknown as Production;
    });
  });
  return { boss, run: (await getRun(run.id))! };
}

describe("learning from results", () => {
  it("the creator database ranks by what collaborations brought", async () => {
    const { boss, run } = await finishedCampaign();
    const roster = (await buildRoster(boss.workspaceId!)).filter((e) => e.results);
    expect(roster).toHaveLength(3);
    const ranked = [...roster].sort((a, b) => resultScore(b) - resultScore(a)).map((e) => e.name);
    const names = run.outreach!.deals.map((d) => d.creatorName);
    expect(ranked).toEqual([names[0], names[2], names[1]]);
    expect(roster.find((e) => e.name === names[0])!.results).toMatchObject({ collaborations: 1, cost: 1000, revenue: 6000, roas: 6, views: 50_000 });
  });

  it("after the campaign: repeat with the best in one click, without the ones not worth repeating", async () => {
    const { boss, run } = await finishedCampaign();
    const names = run.outreach!.deals.map((d) => d.creatorName);
    const card = decisionsFor(run, { locale: "pl" }).find((d) => d.kind === "next_steps")!;
    const repeat = card.options.find((o) => o.id === "repeat")!;
    expect(repeat.effects.join(" ")).toContain(`${names[0]}, ${names[2]}`);
    expect(repeat.effects.join(" ")).toContain(`Nie zaproponuje: ${names[1]}`);

    const after = await applyAction(run.id, repeat.actions[0] as never, "boss@agency.pl");
    const newId = after.outreach!.repeatedRunId!;
    expect(newId).toBeTruthy();
    await expect(applyAction(run.id, repeat.actions[0] as never, "boss@agency.pl")).rejects.toThrow("already_repeated");

    const end = Date.now() + 10_000;
    let next = await getRun(newId);
    while (Date.now() < end && !next?.creators.some((c) => c.vote === "up")) {
      await new Promise((r) => setTimeout(r, 50));
      next = await getRun(newId);
    }
    expect(next!.input.brief).toMatch(/Kampania jesienna[\s\S]*Najlepiej zadziałali: .*Nie proponuj: /);
    expect(next!.creators.filter((c) => c.vote === "up").map((c) => c.name).sort()).toEqual([names[0], names[2]].sort());
    expect((await listRunsByWorkspace(boss.workspaceId!)).length).toBe(2);
    // The card no longer offers to repeat.
    expect(decisionsFor((await getRun(run.id))!, { locale: "pl" }).find((d) => d.kind === "next_steps")).toBeUndefined();
  });
});
