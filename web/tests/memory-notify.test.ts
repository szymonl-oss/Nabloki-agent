import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brandMemory, isOptedOut } from "@/lib/agent/memory";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { attentionItems, notify } from "@/lib/notify";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-mem-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});
afterEach(() => {
  delete process.env.SLACK_WEBHOOK_URL;
  vi.unstubAllGlobals();
});

async function runWithOutreach(url: string) {
  const r = await createNewRun({ url, brief: "", locale: "pl" });
  await fillGaps(r.id);
  const run = (await getRun(r.id))!;
  await startOutreach(run.id, run.creators.slice(0, 3).map((c) => c.id), defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
  return (await getRun(r.id))!;
}

describe("brand memory", () => {
  it("remembers ambassadors, no-repeats and opt-outs for the same website only", async () => {
    const first = await runWithOutreach("https://www.lumi.pl/sklep");
    const [a, b, c] = first.outreach!.deals;
    await updateRun(first.id, (r) => {
      const ds = r.outreach!.deals;
      ds[0].status = "opted_out";
      ds[0].email = "a@x.pl";
      const res = (label: "ambassador" | "no_repeat") =>
        ({ publishedAt: "", snapshots: [], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "not_needed", amount: null, currency: null }, rating: { score: 80, label, reasons: ["ok"] }, nextOfferDrafted: false }) as never;
      ds[1].production = { results: res("ambassador") } as never;
      ds[2].production = { results: res("no_repeat") } as never;
    });
    await runWithOutreach("https://other-brand.pl");

    const mem = await brandMemory("https://lumi.pl");
    expect(mem.optedOut).toEqual([{ name: a.creatorName, email: "a@x.pl" }]);
    expect(mem.ambassadors.map((x) => x.name)).toEqual([b.creatorName]);
    expect(mem.noRepeat).toEqual([c.creatorName]);
    expect(isOptedOut(mem, { name: "someone" }, "A@x.pl".toLowerCase())).toBe(true);
    expect((await brandMemory("https://other-brand.pl", undefined)).ambassadors).toEqual([]);
  });

  it("never hands over a creator who opted out in an earlier campaign of the brand", async () => {
    const first = await runWithOutreach("https://lumi.pl");
    const optedName = first.outreach!.deals[0].creatorName;
    await updateRun(first.id, (r) => (r.outreach!.deals[0].status = "opted_out"));

    const r2 = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
    await fillGaps(r2.id);
    const run2 = (await getRun(r2.id))!;
    // The strategist already leaves them out of the new plan.
    expect(run2.creators.some((c) => c.name === optedName)).toBe(false);
  });
});

describe("notifications", () => {
  it("lists what waits for a person and sends one Slack digest", async () => {
    const run = await runWithOutreach("https://lumi.pl");
    await updateRun(run.id, (r) => {
      const d = r.outreach!.deals[0];
      d.status = "needs_you";
      d.escalation = { reason: "rate_above_limit", summary: "Chce 5000 zł", recommendation: "", suggestedReply: null };
    });
    const fresh = (await getRun(run.id))!;
    const items = attentionItems(fresh);
    expect(items.map((i) => i.text).join(" ")).toContain("Chce 5000 zł");

    process.env.SLACK_WEBHOOK_URL = "https://hooks.example.com/x";
    const fetchMock = vi.fn(async () => new Response("ok"));
    vi.stubGlobal("fetch", fetchMock);
    expect(await notify(fresh, items)).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const body = JSON.parse((fetchMock.mock.calls[0] as unknown as [string, { body: string }])[1].body);
    // The link opens the decisions list, where the person can act right away.
    expect(body.text).toContain("/pl/app/inbox");
  });
});
