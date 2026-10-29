import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AgentError } from "@/lib/agent/engine";
import { runSubmitStep, setAnthropicClientForTests } from "@/lib/agent/llm";

type FakeMessage = { stop_reason: string; content: unknown[] };

/** A fake client whose tool runner yields the given turns, one list per attempt. */
function fakeClient(attempts: FakeMessage[][]) {
  const calls: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        toolRunner(params: Record<string, unknown>) {
          calls.push(params);
          const turns = attempts[calls.length - 1] ?? [];
          return (async function* () {
            for (const t of turns) yield { finalMessage: async () => t };
          })();
        },
      },
    },
  };
  setAnthropicClientForTests(client as unknown as Anthropic);
  return calls;
}

const schema = z.object({ answer: z.string() });
const step = (events: unknown[] = []) => ({
  system: "s",
  prompt: "p",
  effort: "low" as const,
  emit: (e: unknown) => void events.push(e),
  submit: { name: "submit_x", description: "d", schema },
});

afterEach(() => setAnthropicClientForTests(null));

describe("runSubmitStep", () => {
  it("returns the submit tool input and reports research as events", async () => {
    const calls = fakeClient([
      [
        {
          stop_reason: "tool_use",
          content: [
            { type: "server_tool_use", name: "web_search", input: { query: "skincare tiktok" } },
            { type: "server_tool_use", name: "web_fetch", input: { url: "https://brand.pl" } },
          ],
        },
        { stop_reason: "tool_use", content: [{ type: "tool_use", name: "submit_x", input: { answer: "ok" } }] },
      ],
    ]);
    const events: unknown[] = [];
    await expect(runSubmitStep(step(events))).resolves.toEqual({ answer: "ok" });
    expect(events).toEqual([
      { kind: "search", detail: "skincare tiktok" },
      { kind: "fetch", detail: "https://brand.pl" },
    ]);
    expect(calls[0]).toMatchObject({ model: "claude-opus-5-5", fallbacks: "default", output_config: { effort: "low" } });
  });

  it("retries once with a reminder when the model answers in plain text", async () => {
    const calls = fakeClient([
      [{ stop_reason: "end_turn", content: [{ type: "text", text: "here you go" }] }],
      [{ stop_reason: "tool_use", content: [{ type: "tool_use", name: "submit_x", input: { answer: "second" } }] }],
    ]);
    await expect(runSubmitStep(step())).resolves.toEqual({ answer: "second" });
    expect(calls).toHaveLength(2);
    const messages = calls[1].messages as { content: string }[];
    expect(messages[0].content).toContain("must finish by calling the submit_x tool");
  });

  it("ignores an invalid submit and fails after two attempts", async () => {
    fakeClient([
      [{ stop_reason: "end_turn", content: [{ type: "tool_use", name: "submit_x", input: { wrong: 1 } }] }],
      [{ stop_reason: "end_turn", content: [] }],
    ]);
    await expect(runSubmitStep(step())).rejects.toMatchObject({ code: "no_result" });
  });

  it("surfaces a refusal as an AgentError", async () => {
    fakeClient([[{ stop_reason: "refusal", content: [] }]]);
    const err = await runSubmitStep(step()).catch((e) => e);
    expect(err).toBeInstanceOf(AgentError);
    expect(err.code).toBe("refusal");
  });
});
