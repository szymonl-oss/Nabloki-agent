import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps, setEngineForTests } from "@/lib/agent/pipeline";
import { applyAction } from "@/lib/outreach/actions";
import { demoOutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";
import { setMailerForTests, setOutreachEngineForTests, startOutreach, tick } from "@/lib/outreach/runner";
import type { OutreachSettings } from "@/lib/outreach/schemas";
import { getRun, updateRun } from "@/lib/store";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-out-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
  process.env.NABLOKI_DEMO_DAY_MS = "120";
  process.env.NABLOKI_DEMO_HOUR_MS = "40";
  setEngineForTests(null);
  setOutreachEngineForTests(null);
  setMailerForTests(null);
});
afterEach(() => {
  setOutreachEngineForTests(null);
  setMailerForTests(null);
});

async function readyRun() {
  const run = await createNewRun({ url: "https://example.com", brief: "", locale: "pl" });
  await fillGaps(run.id);
  return (await getRun(run.id))!;
}

function settingsFor(run: Awaited<ReturnType<typeof readyRun>>, over: Partial<OutreachSettings> = {}): OutreachSettings {
  return { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0, autonomy: { first: "auto", followUp: "auto", reply: "auto" }, ...over };
}

async function tickFor(runId: string, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    await tick(runId);
    await sleep(30);
  }
}

describe("negotiator loop (demo)", () => {
  it("finds contacts, sends, follows up, reads replies and settles every deal", async () => {
    const run = await readyRun();
    const creators = run.creators.slice(0, 12).map((c) => c.id);
    await startOutreach(run.id, creators, settingsFor(run));
    await tickFor(run.id, 2500);

    const o = (await getRun(run.id))!.outreach!;
    const statuses = o.deals.map((d) => d.status);
    expect(statuses).not.toContain("finding_contact");
    // Nothing is agreed without a person: a creator who accepted waits for confirmation.
    expect(statuses).not.toContain("agreed");
    expect(o.deals.some((d) => d.escalation?.reason === "agreement" && d.escalation.suggestedReply)).toBe(true);
    expect(statuses).toContain("needs_you");
    expect(statuses).toContain("opted_out");
    expect(statuses).toContain("declined");
    expect(statuses).toContain("no_response");

    // Creators without a public email get a DM draft instead of an email.
    for (const d of o.deals.filter((x) => x.status === "manual")) {
      expect(d.email).toBeNull();
      expect(d.messages.every((m) => m.status === "manual")).toBe(true);
    }
    // Nothing is ever sent after an opt-out.
    for (const d of o.deals.filter((x) => x.status === "opted_out")) {
      const optOutAt = d.messages.find((m) => m.direction === "in")!.sentAt!;
      expect(d.messages.filter((m) => m.direction === "out" && m.status === "sent" && m.sentAt! > optOutAt)).toHaveLength(0);
    }
    // No-response deals got exactly two follow-ups, each with the legal footer.
    const silent = o.deals.find((d) => d.status === "no_response")!;
    const fups = silent.messages.filter((m) => m.kind === "followup" && m.status === "sent");
    expect(fups).toHaveLength(2);
    expect(fups.every((m) => m.body.includes("STOP"))).toBe(true);
    // Escalated fee is above the limit and nothing was agreed for it.
    const esc = o.deals.find((d) => d.escalation?.reason === "rate_above_limit")!;
    expect(esc.escalation?.reason).toBe("rate_above_limit");
    expect(esc.agreedRate).toBeNull();
  }, 15000);

  it("a veto in the window stops the first email from going out", async () => {
    const run = await readyRun();
    const [first] = run.creators;
    await startOutreach(run.id, [first.id], settingsFor(run, { vetoHours: 20, autonomy: { first: "veto", followUp: "auto", reply: "auto" } }));
    await tick(run.id);
    let deal = (await getRun(run.id))!.outreach!.deals[0];
    if (deal.status === "manual") return; // demo creator without email: nothing to veto
    const msg = deal.messages[0];
    expect(msg.status).toBe("scheduled");
    await applyAction(run.id, { action: "cancel", messageId: msg.id });
    await tickFor(run.id, 1200);
    deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(deal.status).toBe("stopped");
    expect(deal.messages.some((m) => m.status === "sent")).toBe(false);
  }, 10000);

  it("pausing stops all sending; approval mode waits for a click", async () => {
    const run = await readyRun();
    const ids = run.creators.slice(0, 6).map((c) => c.id);
    await startOutreach(run.id, ids, settingsFor(run, { autonomy: { first: "approve", followUp: "auto", reply: "auto" } }));
    await tick(run.id);
    await tick(run.id);
    let o = (await getRun(run.id))!.outreach!;
    const waiting = o.deals.flatMap((d) => d.messages).filter((m) => m.status === "awaiting_approval");
    expect(waiting.length).toBeGreaterThan(0);
    expect(o.deals.flatMap((d) => d.messages).some((m) => m.status === "sent")).toBe(false);

    await applyAction(run.id, { action: "pause" });
    await applyAction(run.id, { action: "approve", messageId: waiting[0].id });
    await tickFor(run.id, 300);
    o = (await getRun(run.id))!.outreach!;
    expect(o.deals.flatMap((d) => d.messages).some((m) => m.status === "sent")).toBe(false);

    await applyAction(run.id, { action: "resume" });
    await tick(run.id);
    o = (await getRun(run.id))!.outreach!;
    expect(o.deals.flatMap((d) => d.messages).filter((m) => m.status === "sent")).toHaveLength(1);
  }, 10000);

  it("respects the daily sending limit", async () => {
    const run = await readyRun();
    await startOutreach(run.id, run.creators.slice(0, 10).map((c) => c.id), settingsFor(run, { dailyLimit: 2 }));
    for (let i = 0; i < 6; i++) await tick(run.id);
    const o = (await getRun(run.id))!.outreach!;
    expect(o.deals.flatMap((d) => d.messages).filter((m) => m.status === "sent").length).toBeLessThanOrEqual(2);
    expect(o.events.some((e) => e.kind === "daily_limit")).toBe(true);
  }, 10000);
});

describe("negotiator loop (real mailbox, faked)", () => {
  it("threads replies by Message-ID and never processes the same email twice", async () => {
    const run = await readyRun();
    await updateRun(run.id, (r) => (r.demo = false));
    setOutreachEngineForTests(demoOutreachEngine);
    const sent: { to: string; subject: string; inReplyTo?: string | null }[] = [];
    let n = 0;
    setMailerForTests({
      send: async (mail) => {
        sent.push(mail);
        return { messageId: `<out-${++n}@brand.pl>` };
      },
      fetch: async () =>
        sent.length
          ? [1, 2].map(() => ({
              from: "someone-else@gmail.com",
              subject: `Re: ${sent[0].subject}`,
              text: "Hej! Brzmi ciekawie, jakie są terminy?",
              messageId: "<reply-1@gmail.com>",
              inReplyTo: "<out-1@brand.pl>",
              references: ["<out-1@brand.pl>"],
              date: new Date().toISOString(),
            }))
          : [],
    });
    const withEmail = run.creators.find((c) => c.name.length % 5 !== 0)!;
    await startOutreach(run.id, [withEmail.id], settingsFor(run, { autonomy: { first: "auto", followUp: "auto", reply: "approve" } }));
    for (let i = 0; i < 4; i++) await tick(run.id);

    const deal = (await getRun(run.id))!.outreach!.deals[0];
    expect(sent).toHaveLength(1);
    expect(deal.messages.filter((m) => m.direction === "in")).toHaveLength(1);
    expect(deal.status).toBe("replied");
    expect(deal.messages.at(-1)).toMatchObject({ kind: "reply", status: "awaiting_approval" });
  }, 10000);
});
