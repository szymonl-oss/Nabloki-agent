import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaMessage, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta";
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import type { z } from "zod";
import { AgentError, type Emit } from "./engine";

export const MODEL = "claude-opus-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";

// Server-side refusal fallback: the API re-routes a declined request itself.
const FALLBACK = { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const };

let client: Anthropic | null = null;
export const anthropic = () => (client ??= new Anthropic());

export function setAnthropicClientForTests(c: Anthropic | null) {
  client = c;
}

/** Turns tool calls in a model turn into progress events for the UI. */
async function emitToolEvents(message: BetaMessage, submitName: string, emit: Emit) {
  for (const block of message.content) {
    if (block.type === "server_tool_use") {
      const input = (block.input ?? {}) as { query?: string; url?: string };
      if (block.name === "web_search" && input.query) await emit({ kind: "search", detail: input.query });
      if (block.name === "web_fetch" && input.url) await emit({ kind: "fetch", detail: input.url });
    } else if (block.type === "tool_use" && block.name.startsWith("youtube_")) {
      const input = (block.input ?? {}) as { query?: string; handle?: string };
      await emit({ kind: "youtube", detail: input.query ?? input.handle ?? "" });
    } else if (block.type === "tool_use" && block.name === submitName) {
      // handled by the caller
    }
  }
}

type SubmitStep<S extends z.ZodType> = {
  system: string;
  prompt: string;
  submit: { name: string; description: string; schema: S };
  tools?: (BetaToolUnion | BetaRunnableTool<never>)[];
  effort: Effort;
  maxIterations?: number;
  emit: Emit;
};

/**
 * Runs an agent loop with research tools and ends when the model calls the strict
 * `submit_*` tool. Its input is the step's result. Structured outputs can't be used
 * here because they don't combine with web-search citations.
 */
export async function runSubmitStep<S extends z.ZodType>(step: SubmitStep<S>): Promise<z.infer<S>> {
  const { submit } = step;
  const submitTool = betaZodTool({
    name: submit.name,
    description: submit.description,
    inputSchema: submit.schema,
    strict: true,
    // Normally not reached: the loop below stops as soon as a valid submit appears.
    run: async () => "Saved. Stop now.",
  });

  for (let attempt = 0; attempt < 2; attempt++) {
    const reminder =
      attempt === 0
        ? ""
        : `\n\nIMPORTANT: you must finish by calling the ${submit.name} tool with your result. Do not answer in plain text.`;

    let runner;
    try {
      // Streaming: research turns with web search can run for minutes, and the SDK
      // refuses long non-streaming requests. (Without eager input streaming, so the
      // strict submit schema keeps being enforced server-side.)
      runner = anthropic().beta.messages.toolRunner({
        stream: true,
        model: MODEL,
        max_tokens: 32000,
        system: step.system,
        output_config: { effort: step.effort },
        ...FALLBACK,
        tools: [...(step.tools ?? []), submitTool],
        tool_choice: { type: "auto" },
        max_iterations: step.maxIterations ?? 12,
        messages: [{ role: "user", content: step.prompt + reminder }],
      });
    } catch (err) {
      throw new AgentError("api", String(err));
    }

    let last: BetaMessage | null = null;
    try {
      for await (const stream of runner) {
        const message = await stream.finalMessage();
        last = message;
        await emitToolEvents(message, submit.name, step.emit);
        for (const block of message.content) {
          if (block.type !== "tool_use" || block.name !== submit.name) continue;
          const parsed = submit.schema.safeParse(block.input);
          if (parsed.success) return parsed.data;
        }
      }
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw new AgentError("api", `${err.status}: ${err.message}`);
      if (err instanceof Anthropic.AnthropicError) throw new AgentError("api", err.message);
      throw err;
    }

    if (last?.stop_reason === "refusal") throw new AgentError("refusal");
    if (last?.stop_reason === "max_tokens") throw new AgentError("max_tokens");
  }

  throw new AgentError("no_result", `model did not call ${submit.name}`);
}

/** Single structured call with no tools. */
export async function runParseStep<S extends z.ZodType>(input: {
  system: string;
  prompt: string;
  schema: S;
  effort: Effort;
}): Promise<z.infer<S>> {
  let response;
  try {
    response = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: 16000,
      system: input.system,
      output_config: { effort: input.effort, format: betaZodOutputFormat(input.schema) },
      ...FALLBACK,
      messages: [{ role: "user", content: input.prompt }],
    });
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw new AgentError("api", `${err.status}: ${err.message}`);
    if (err instanceof Anthropic.AnthropicError) throw new AgentError("api", err.message);
    throw err;
  }
  if (response.stop_reason === "refusal") throw new AgentError("refusal");
  if (response.stop_reason === "max_tokens") throw new AgentError("max_tokens");
  if (!response.parsed_output) throw new AgentError("no_result");
  return response.parsed_output as z.infer<S>;
}
