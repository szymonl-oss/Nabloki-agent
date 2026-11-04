// kie.ai first, Anthropic as the spare: two local servers that speak the Messages API.
import { mkdtemp } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { runParseStep } from "@/lib/agent/llm";
import { configuredProviders, forgetKieGapsForTests, kieGaps, withProvider } from "@/lib/agent/providers";
import { createNewRun, isDemoMode, resumeInterrupted, staleCheck } from "@/lib/agent/pipeline";
import { flushUsage, usageFor, withUsageScope } from "@/lib/agent/usage";
import { getRun, updateRun } from "@/lib/store";

type Hit = { headers: IncomingHttpHeaders; body: Record<string, unknown> };
type Fake = { server: Server; hits: Hit[]; answer: (body: Record<string, unknown>) => { status: number; body: unknown }; url: string };

const message = (text: string) => ({
  id: "msg_1",
  type: "message",
  role: "assistant",
  model: "claude-opus-4-5-20251101", // kie.ai's examples answer with another name: we price by what we asked for
  content: [{ type: "text", text }],
  stop_reason: "end_turn",
  stop_sequence: null,
  usage: { input_tokens: 1_000_000, output_tokens: 0 },
});
const ok = () => ({ status: 200, body: message(JSON.stringify({ answer: "tak" })) });
const err = (status: number, msg: string) => ({ status, body: { type: "error", error: { type: status >= 500 ? "api_error" : "invalid_request_error", message: msg } } });

async function fake(): Promise<Fake> {
  const f = { hits: [] as Hit[], answer: ok } as unknown as Fake;
  f.server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw || "{}");
      f.hits.push({ headers: req.headers, body });
      const a = f.answer(body);
      res.writeHead(a.status, { "content-type": "application/json", "request-id": "req_test" });
      res.end(JSON.stringify(a.body));
    });
  });
  await new Promise<void>((r) => f.server.listen(0, "127.0.0.1", r));
  f.url = `http://127.0.0.1:${(f.server.address() as AddressInfo).port}`;
  return f;
}

let kie: Fake;
let ant: Fake;
beforeAll(async () => {
  kie = await fake();
  ant = await fake();
});
afterAll(() => {
  kie.server.close();
  ant.server.close();
});
beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-prov-"));
  process.env.KIE_API_KEY = "kie-key";
  process.env.KIE_BASE_URL = kie.url;
  process.env.ANTHROPIC_API_KEY = "sk-ant";
  process.env.ANTHROPIC_BASE_URL = ant.url;
  delete process.env.NABLOKI_DEMO;
  delete process.env.VERCEL;
  forgetKieGapsForTests();
  kie.hits.length = 0;
  ant.hits.length = 0;
  kie.answer = ok;
  ant.answer = ok;
});

const ask = () => withUsageScope("ws-1", () => runParseStep({ system: "s", prompt: "p", schema: z.object({ answer: z.string() }), effort: "low", task: "outreach" }));
const search = () =>
  withProvider(["tools", "web"], (client) => client.messages.create({ model: "claude-opus-5-5", max_tokens: 10, messages: [{ role: "user", content: "x" }], tools: [{ type: "web_search_20260209", name: "web_search" }] as never }));

describe("AI providers", () => {
  it("kie.ai goes first with its key, and its use is priced at kie.ai's rates", async () => {
    expect(await ask()).toEqual({ answer: "tak" });
    expect(kie.hits).toHaveLength(1);
    expect(ant.hits).toHaveLength(0);
    expect(kie.hits[0].headers.authorization).toBe("Bearer kie-key");
    // Anthropic's own server-side fallback isn't sent to kie.ai.
    expect(kie.hits[0].headers["anthropic-beta"] ?? "").not.toContain("server-side-fallback");
    await flushUsage();
    const u = await usageFor("ws-1");
    expect(u.byModel["kie:claude-opus-5-5"]).toBeCloseTo(1.6, 5);
  });

  it("a feature kie.ai refuses goes to Anthropic, and for a day such requests go there directly", async () => {
    kie.answer = (body) => (Array.isArray(body.tools) ? err(400, "tool type web_search_20260209 is not supported") : ok());
    await search();
    expect(kie.hits).toHaveLength(1);
    expect(ant.hits).toHaveLength(1);
    expect(Object.keys(await kieGaps())).toEqual(["web"]);

    await search();
    expect(kie.hits).toHaveLength(1); // straight to Anthropic
    expect(ant.hits).toHaveLength(2);

    // Requests without web search still go to kie.ai.
    await ask();
    expect(kie.hits).toHaveLength(2);
    expect(ant.hits).toHaveLength(2);
  });

  it("kie.ai down: that request goes to Anthropic, the next one tries kie.ai again", async () => {
    kie.answer = () => err(503, "overloaded");
    expect(await ask()).toEqual({ answer: "tak" });
    expect(ant.hits).toHaveLength(1);
    expect(await kieGaps()).toEqual({});
    kie.answer = ok;
    await ask();
    expect(kie.hits.length).toBeGreaterThanOrEqual(3); // one retry on the outage, then the next request
    expect(ant.hits).toHaveLength(1);
  });

  it("only a kie.ai key: its errors are reported as before; no key at all: the demo", async () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(configuredProviders()).toEqual(["kie"]);
    expect(isDemoMode()).toBe(false);
    kie.answer = () => err(400, "bad request");
    await expect(ask()).rejects.toMatchObject({ code: "api" });
    expect(ant.hits).toHaveLength(0);
    delete process.env.KIE_API_KEY;
    expect(isDemoMode()).toBe(true);
  });
});

describe("interrupted work on Vercel", () => {
  it("is noticed after 6 minutes and picked up once by itself", async () => {
    process.env.VERCEL = "1";
    process.env.NABLOKI_DEMO = "1";
    const run = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: undefined });
    const old = (min: number) =>
      updateRun(run.id, (r) => {
        r.status = "creators";
      }).then(async () => {
        const fresh = (await getRun(run.id))!;
        return { ...fresh, updatedAt: new Date(Date.now() - min * 60_000).toISOString() };
      });

    const r5 = await old(5);
    expect(await staleCheck(r5)).toBe(r5);

    const r7 = await old(7);
    const first = await resumeInterrupted(r7, await staleCheck(r7));
    expect(first.resume).toBe(true);
    expect(first.run).toMatchObject({ status: "creators", error: null });

    // Interrupted again soon after: stays an error for the person.
    const again = { ...(await old(7)), autoResumedAt: first.run.autoResumedAt };
    const second = await resumeInterrupted(again, await staleCheck(again));
    expect(second.resume).toBe(false);
    expect(second.run.error).toBe("interrupted");
  });
});
