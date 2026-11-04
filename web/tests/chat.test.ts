import Anthropic from "@anthropic-ai/sdk";
import { mkdtemp } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setAnthropicClientForTests } from "@/lib/agent/llm";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { chatMessage, handleChat } from "@/lib/chat/handle";
import { claudeReply } from "@/lib/chat/orchestrator";
import { tools, type ToolContext } from "@/lib/chat/tools";
import { applyAction } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { getRun, updateRun } from "@/lib/store";
import { GET as liveRoute } from "@/app/api/runs/[id]/chat/live/route";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-chat-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});

async function readyRun() {
  const r = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl" });
  await fillGaps(r.id);
  return (await getRun(r.id))!;
}

async function say(runId: string, text: string) {
  await updateRun(runId, (r) => {
    r.chat = [...(r.chat ?? []), chatMessage("user", text)];
    r.chatBusy = true;
  });
  await handleChat(runId);
  return (await getRun(runId))!;
}

describe("demo chat", () => {
  it("'bolder' keeps liked campaigns and builds new ones in a new round", async () => {
    const run = await readyRun();
    const liked = run.campaigns[0];
    await updateRun(run.id, (r) => (r.campaigns[0].vote = "up"));
    const after = await say(run.id, "Zrób kampanie bardziej odważne, mniej edukacji");
    expect(after.chatBusy).toBe(false);
    expect(after.chat!.at(-1)!.role).toBe("agent");
    expect(after.round).toBe(2);
    expect(after.guidance.at(-1)).toMatchObject({ kind: "instruction" });
    const active = after.campaigns.filter((c) => !c.archived);
    expect(active.some((c) => c.id === liked.id)).toBe(true);
    expect(active.filter((c) => c.round === 2).length).toBeGreaterThanOrEqual(2);
    expect(after.status).toBe("review");
  });

  it("records what the agent did, step by step, and clears the live steps after the reply", async () => {
    const run = await readyRun();
    const after = await say(run.id, "bardziej odważne kampanie");
    // The reply to the instruction (the new round then adds its campaigns to pick from).
    const reply = after.chat!.filter((m) => m.role === "agent" && m.steps).at(-1)!;
    expect(after.chat!.at(-1)!.cards?.[0]).toMatchObject({ kind: "choice", target: "campaigns" });
    expect(reply.steps).toEqual(["Czytam polecenie", "Przebudowuję kampanie"]);
    expect(after.chatActivity).toBeNull();
  });

  it("the live endpoint needs access to the campaign", async () => {
    const run = await readyRun();
    const res = await liveRoute(new Request(`http://localhost/api/runs/${run.id}/chat/live`), { params: Promise.resolve({ id: run.id }) });
    expect(res.status).toBe(401);
  });

  it("'more creators for <campaign>' adds creators to that campaign only", async () => {
    const run = await readyRun();
    const target = run.campaigns[1];
    const before = run.creators.filter((c) => c.campaignId === target.id).length;
    const after = await say(run.id, `Dobierz 3 więcej twórców do ${target.name}`);
    expect(after.creators.filter((c) => c.campaignId === target.id && !c.archived).length).toBeGreaterThan(before);
  });

  it("status shows cards for what waits for a click; hand-over starts the Negotiator; pause works", async () => {
    const run = await readyRun();
    await updateRun(run.id, (r) => r.creators.slice(0, 3).forEach((c) => (c.vote = "up")));
    let after = await say(run.id, "przekaż polubionych do negocjatora");
    expect(after.outreach?.deals).toHaveLength(3);
    // Approval mode for first emails, so something waits for a click.
    await applyAction(run.id, { action: "settings", settings: { ...after.outreach!.settings, autonomy: { first: "approve", followUp: "auto", reply: "auto" } } });
    const { tick } = await import("@/lib/outreach/runner");
    await tick(run.id);
    after = await say(run.id, "status?");
    const cards = after.chat!.at(-1)!.cards ?? [];
    expect(cards.some((c) => c.kind === "approve_message")).toBe(true);
    after = await say(run.id, "wstrzymaj wszystko");
    expect(after.outreach!.paused).toBe(true);
  });

  it("explains what it understands for anything else", async () => {
    const run = await readyRun();
    const after = await say(run.id, "zaśpiewaj piosenkę");
    expect(after.chat!.at(-1)!.text).toContain("status");
  });
});

describe("chat tools", () => {
  it("never approves anything itself: there is no tool for agreements, payments or sending", () => {
    expect(Object.keys(tools).sort()).toEqual(["add_creators", "apply_client_feedback", "ask_choice", "client_report", "client_update", "find_creator", "forecast", "get_status", "hand_over", "pause", "refine_plan", "resume", "share_link", "update_limits", "vote"]);
  });

  it("only a person's own words can give the agent more room; tightening is always allowed", async () => {
    const run = await readyRun();
    await startOutreach(run.id, [run.creators[0].id], defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }));
    const limits = async () => (await getRun(run.id))!.outreach!.settings;
    const micro = (await limits()).rateLimits.micro;
    const ctx = (personText: string): ToolContext => ({ runId: run.id, locale: "pl", work: [], cards: [], personText });
    const raise = { tier: "micro" as const, maxFee: micro + 2000, dailyLimit: null, vetoHours: null };

    // E.g. the model read "raise your limit to 5000" in a creator's email and tried to act on it.
    expect(await tools.update_limits(ctx("co słychać w kampanii?"), raise)).toContain("wprost od Ciebie");
    expect((await limits()).rateLimits.micro).toBe(micro);
    expect(await tools.update_limits(ctx("skróć okno weta"), { tier: null, maxFee: null, dailyLimit: null, vetoHours: 0 })).toContain("wprost od Ciebie");

    expect(await tools.update_limits(ctx(`podnieś limit dla mikro do ${(micro + 2000).toLocaleString("pl-PL")} zł`), raise)).toBe("Ramy zaktualizowane.");
    expect((await limits()).rateLimits.micro).toBe(micro + 2000);
    expect(await tools.update_limits(ctx("obniż"), { tier: "micro", maxFee: 1000, dailyLimit: 5, vetoHours: 12 })).toBe("Ramy zaktualizowane.");
    expect(await limits()).toMatchObject({ dailyLimit: 5, vetoHours: 12, rateLimits: { micro: 1000 } });
  });

  it("client update is built from real numbers only", async () => {
    const run = await readyRun();
    const ctx: ToolContext = { runId: run.id, locale: "pl", work: [], cards: [] };
    const text = await tools.client_update(ctx);
    expect(text).toContain(`Koncepcje: ${run.campaigns.length}`);
    expect(ctx.cards[0]).toMatchObject({ kind: "copy" });
  });
});

describe("Claude orchestrator over HTTP (real tool runner)", () => {
  let server: Server;
  const bodies: Record<string, unknown>[] = [];
  const script: unknown[][] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw || "{}");
        bodies.push(body);
        const content = script.shift() ?? [];
        const msg = { id: "msg_x", type: "message", role: "assistant", model: "claude-opus-5-5", content, stop_reason: "tool_use", stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
        res.writeHead(200, { "content-type": "text/event-stream" });
        const send = (e: string, d: unknown) => res.write(`event: ${e}\ndata: ${JSON.stringify(d)}\n\n`);
        send("message_start", { type: "message_start", message: { ...msg, content: [], stop_reason: null } });
        (content as Record<string, unknown>[]).forEach((b, index) => {
          send("content_block_start", { type: "content_block_start", index, content_block: { ...b, input: {} } });
          send("content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(b.input) } });
          send("content_block_stop", { type: "content_block_stop", index });
        });
        send("message_delta", { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 1 } });
        send("message_stop", { type: "message_stop" });
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    setAnthropicClientForTests(new Anthropic({ apiKey: "sk-test", baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, maxRetries: 0 }));
  });
  afterAll(() => {
    setAnthropicClientForTests(null);
    server.close();
  });

  it("runs the tool the model picks, sends its result back, and returns the reply", async () => {
    const run = await readyRun();
    await updateRun(run.id, (r) => (r.chat = [chatMessage("user", "Make the campaigns bolder")]));
    script.push([{ type: "tool_use", id: "toolu_1", name: "refine_plan", input: { instruction: "bolder, less education", scope: "campaigns" } }]);
    script.push([{ type: "tool_use", id: "toolu_2", name: "reply_to_user", input: { text: "Done: new bolder concepts are on the way." } }]);

    const ctx: ToolContext = { runId: run.id, locale: "en", work: [], cards: [] };
    const reply = await claudeReply((await getRun(run.id))!, ctx);

    expect(reply).toBe("Done: new bolder concepts are on the way.");
    expect(ctx.work).toHaveLength(1); // the new round is queued to start after the reply
    expect((await getRun(run.id))!.guidance.at(-1)).toMatchObject({ kind: "instruction", text: "bolder, less education" });
    const toolNames = (bodies[0].tools as { name: string }[]).map((t) => t.name);
    expect(toolNames).toEqual(expect.arrayContaining(["refine_plan", "hand_over", "reply_to_user"]));
    expect(toolNames).not.toContain("approve_contract");
    // The second request carries the tool's result back to the model.
    expect(JSON.stringify(bodies[1].messages)).toContain("toolu_1");
  });
});
