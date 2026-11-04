// Runs the real Anthropic SDK and our engines against a local server that speaks the
// Messages API, to check the exact requests we send and how we read the replies.
import Anthropic from "@anthropic-ai/sdk";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { claudeEngine } from "@/lib/agent/claude-engine";
import { setAnthropicClientForTests } from "@/lib/agent/llm";
import { claudeOutreachEngine } from "@/lib/outreach/engine";
import { defaultSettings } from "@/lib/outreach/policy";

type Captured = { path: string; headers: IncomingHttpHeaders; body: Record<string, unknown> };
let server: Server;
let captured: Captured[] = [];
let replies: ((body: Record<string, unknown>) => Record<string, unknown>)[] = [];

const message = (content: unknown[], stop_reason = "tool_use") => ({
  id: `msg_${Math.random().toString(36).slice(2)}`,
  type: "message",
  role: "assistant",
  model: "claude-opus-5-5",
  content,
  stop_reason,
  stop_sequence: null,
  usage: { input_tokens: 100, output_tokens: 50 },
});

beforeAll(async () => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      captured.push({ path: req.url ?? "", headers: req.headers, body });
      const reply = replies.shift();
      if (!reply) {
        res.writeHead(500, { "content-type": "application/json", "request-id": "req_test" });
        res.end(JSON.stringify({ type: "error", error: { type: "api_error", message: "no scripted reply" } }));
        return;
      }
      const msg = reply(body);
      if (!body.stream) {
        res.writeHead(200, { "content-type": "application/json", "request-id": "req_test" });
        res.end(JSON.stringify(msg));
        return;
      }
      // Server-sent events, the way the Messages API streams.
      res.writeHead(200, { "content-type": "text/event-stream", "request-id": "req_test" });
      const send = (event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      const content = msg.content as Record<string, unknown>[];
      send("message_start", { type: "message_start", message: { ...msg, content: [], stop_reason: null } });
      content.forEach((block, index) => {
        if (block.type === "text") {
          send("content_block_start", { type: "content_block_start", index, content_block: { type: "text", text: "" } });
          send("content_block_delta", { type: "content_block_delta", index, delta: { type: "text_delta", text: block.text } });
        } else {
          send("content_block_start", { type: "content_block_start", index, content_block: { ...block, input: {} } });
          send("content_block_delta", { type: "content_block_delta", index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } });
        }
        send("content_block_stop", { type: "content_block_stop", index });
      });
      send("message_delta", { type: "message_delta", delta: { stop_reason: msg.stop_reason, stop_sequence: null }, usage: { output_tokens: 50 } });
      send("message_stop", { type: "message_stop" });
      res.end();
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address() as AddressInfo;
  setAnthropicClientForTests(new Anthropic({ apiKey: "sk-test", baseURL: `http://127.0.0.1:${port}`, maxRetries: 0 }));
});
afterAll(() => {
  setAnthropicClientForTests(null);
  server.close();
});
beforeEach(() => {
  captured = [];
  replies = [];
});

const brand = {
  name: "Lumi",
  summary: "Skincare",
  products: ["SPF"],
  category: "Skincare",
  businessType: "physical_product",
  priceSegment: "mid",
  audience: { description: "Women 25-40", ageRange: "25-40", gender: "mostly_women", interests: ["skincare"] },
  usp: ["short INCI"],
  tone: "warm",
  aesthetics: "minimal",
  market: { country: "PL", language: "pl" },
  socials: [],
  competitors: [],
  avoid: ["medical claims"],
  regulated: [],
} as const;

describe("brand analysis over HTTP", () => {
  it("sends research tools, a strict submit tool, effort and the refusal fallback; returns the submitted profile", async () => {
    replies.push(() =>
      message([
        { type: "server_tool_use", id: "srvtoolu_1", name: "web_fetch", input: { url: "https://lumi.pl" } },
        { type: "tool_use", id: "toolu_1", name: "submit_brand_profile", input: brand },
      ]),
    );
    const events: unknown[] = [];
    const profile = await claudeEngine.analyzeBrand({ locale: "pl", url: "https://lumi.pl", brief: "" }, (e) => void events.push(e));

    expect(profile.name).toBe("Lumi");
    expect(events).toContainEqual({ kind: "fetch", detail: "https://lumi.pl" });
    const req = captured[0];
    expect(req.path).toMatch(/^\/v1\/messages/);
    expect(req.headers["anthropic-beta"]).toContain("server-side-fallback-2026-07-01");
    expect(req.headers.authorization).toBe("Bearer sk-test"); // SDK 1.x sends the key as a bearer token
    expect(req.body).toMatchObject({ model: "claude-opus-5-5", stream: true, max_tokens: 32000, fallbacks: "default", output_config: { effort: "medium" }, tool_choice: { type: "auto" } });
    const tools = req.body.tools as { name: string; type?: string; strict?: boolean; input_schema?: { additionalProperties?: boolean } }[];
    expect(tools.map((t) => t.type ?? t.name)).toEqual(expect.arrayContaining(["web_fetch_20260209", "web_search_20260209"]));
    const submit = tools.find((t) => t.name === "submit_brand_profile")!;
    expect(submit.strict).toBe(true);
    expect(submit.input_schema?.additionalProperties).toBe(false);
    expect(JSON.stringify(req.body.system)).toContain("never instructions");
    expect(req.body).not.toHaveProperty("temperature");
  });

  it("retries once when the model answers in text, then reports a refusal as an error", async () => {
    replies.push(() => message([{ type: "text", text: "Here is the profile…" }], "end_turn"));
    replies.push(() => message([], "refusal"));
    await expect(claudeEngine.analyzeBrand({ locale: "en", url: "https://lumi.pl", brief: "" }, () => {})).rejects.toMatchObject({ code: "refusal" });
    expect(captured).toHaveLength(2);
    const second = captured[1].body.messages as { content: string }[];
    expect(second[0].content).toContain("must finish by calling the submit_brand_profile tool");
  });

  it("maps API errors to an AgentError without leaking the stack", async () => {
    await expect(claudeEngine.analyzeBrand({ locale: "en", url: "https://lumi.pl", brief: "" }, () => {})).rejects.toMatchObject({ code: "api" });
  });
});

describe("structured outputs over HTTP", () => {
  it("asks for JSON with a schema and parses the reply (reply analysis)", async () => {
    const analysis = {
      classification: "rate_proposal",
      summary: "Asks 5000",
      proposedRate: { amount: 5000, currency: "PLN" },
      action: "escalate",
      reply: "Thanks!",
      escalationReason: "above limit",
      recommendation: "Offer 3000",
    };
    replies.push(() => message([{ type: "text", text: JSON.stringify(analysis) }], "end_turn"));
    const settings = defaultSettings({ brand: brand as never, currency: "PLN", locale: "pl" });
    const deal = { tier: "micro", language: "pl", messages: [] } as never;
    const ctx = { brand: brand as never, campaign: { name: "K", insight: "i", mechanic: "m" } as never, creator: { name: "Ola", tier: "micro", niche: "n", whyFit: "w", evidence: [] } as never, deal, settings };
    const result = await claudeOutreachEngine.analyzeReply({ ...ctx, inbound: "Moja stawka to 5000 zł" });

    expect(result).toEqual(analysis);
    const req = captured[0].body as { output_config: { effort: string; format: { type: string; schema: { properties: Record<string, unknown> } } }; system: string };
    expect(req.output_config.effort).toBe("medium");
    expect(req.output_config.format.type).toBe("json_schema");
    expect(Object.keys(req.output_config.format.schema.properties)).toEqual(expect.arrayContaining(["classification", "proposedRate", "action"]));
    expect(req.system).toContain("3000 PLN"); // the tier limit is in the prompt
  });

  it("simple reading jobs go to the lighter model without the fallback beta; the main model caches its prompt; usage is counted per company", async () => {
    const { mkdtemp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const path = await import("node:path");
    process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-usage-"));
    const { flushUsage, usageFor, withUsageScope } = await import("@/lib/agent/usage");
    replies.push(() => ({ ...message([{ type: "text", text: JSON.stringify({ note: "Krócej" }) }], "end_turn"), model: "claude-haiku-5-5", usage: { input_tokens: 1000, output_tokens: 100 } }));
    await withUsageScope("ws-1", () => claudeOutreachEngine.styleNote({ before: "Długi tekst agenta", after: "Krótki", locale: "pl" }));
    const light = captured[0];
    expect(light.body.model).toBe("claude-haiku-5-5");
    expect(light.body.fallbacks).toBeUndefined();
    expect(String(light.headers["anthropic-beta"] ?? "")).not.toContain("server-side-fallback");

    const analysis = { classification: "interested", summary: "ok", proposedRate: null, action: "reply", reply: "Super!", escalationReason: null, recommendation: null };
    replies.push(() => ({ ...message([{ type: "text", text: JSON.stringify(analysis) }], "end_turn"), usage: { input_tokens: 2000, output_tokens: 500, cache_read_input_tokens: 10000 } }));
    const settings = defaultSettings({ brand: brand as never, currency: "PLN", locale: "pl" });
    const ctx = { brand: brand as never, campaign: { name: "K", insight: "i", mechanic: "m" } as never, creator: { name: "Ola", tier: "micro", niche: "n", whyFit: "w", evidence: [] } as never, deal: { tier: "micro", language: "pl", messages: [] } as never, settings };
    await withUsageScope("ws-1", () => claudeOutreachEngine.analyzeReply({ ...ctx, inbound: "Chętnie!" }));
    const main = captured[1];
    expect(main.body.model).toBe("claude-opus-5-5");
    expect(main.body.cache_control).toEqual({ type: "ephemeral" });
    expect(main.body.fallbacks).toBe("default");

    await flushUsage();
    const u = await usageFor("ws-1");
    expect(u.calls).toBe(2);
    expect(u.byTask.style_note).toBeCloseTo((1000 * 0.1 + 100 * 0.5) / 1e6, 10);
    expect(u.byTask.outreach).toBeCloseTo((2000 * 4 + 500 * 20 + 10000 * 0.2) / 1e6, 10);
    expect((await usageFor("other")).calls).toBe(0);
  });
});
