import Anthropic from "@anthropic-ai/sdk";
import { betaZodTool } from "@anthropic-ai/sdk/helpers/beta/zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaMessage, BetaToolUnion } from "@anthropic-ai/sdk/resources/beta";
import type { BetaRunnableTool } from "@anthropic-ai/sdk/lib/tools/BetaRunnableTool";
import type { z } from "zod";
import { AgentError, type Emit } from "./engine";
import { pricedModel, setClientOverride, withProvider, type Need, type Provider } from "./providers";
import { recordUsage, type Task, type Usage } from "./usage";

export const MODEL = "claude-opus-5-5";
type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/**
 * The model per task. Research, negotiation and anything a creator or client reads use the
 * main model; simple reading jobs (translating, reading an invoice or a rate card, sorting
 * comments, a one-line style note) use a lighter one. Both can be changed in the environment.
 */
const LIGHT_TASKS: Task[] = ["translate", "read_invoice", "read_rate_card", "comments", "style_note"];
export const modelFor = (task?: Task) => (task && LIGHT_TASKS.includes(task) ? (process.env.NABLOKI_MODEL_LIGHT || "claude-haiku-5-5") : (process.env.NABLOKI_MODEL || MODEL));

// Server-side refusal fallback: the API re-routes a declined request itself (Opus and Sonnet only;
// Haiku has no server-side fallback, so a refusal there is reported like any other).
const fallbackFor = (model: string) => (/opus|sonnet|fable/.test(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {});

/** For calls made outside runSubmitStep/runParseStep (reading files): counted the same way. */
export const countUsage = (model: string, usage: Usage | null | undefined, task: Task) => recordUsage(model, usage, task);

export function setAnthropicClientForTests(c: Anthropic | null) {
  setClientOverride(c);
}

/** Server tools (web search, web fetch) among a step's tools: kie.ai may not offer them. */
const usesWeb = (tools: SubmitStep<z.ZodType>["tools"]) => (tools ?? []).some((t) => "type" in t && typeof t.type === "string" && /^web_(search|fetch)_/.test(t.type));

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
  task?: Task;
};

/**
 * Runs an agent loop with research tools and ends when the model calls the strict
 * `submit_*` tool. Its input is the step's result. Structured outputs can't be used
 * here because they don't combine with web-search citations.
 */
export async function runSubmitStep<S extends z.ZodType>(step: SubmitStep<S>): Promise<z.infer<S>> {
  const { submit } = step;
  const model = modelFor(step.task);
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

    const needs: Need[] = usesWeb(step.tools) ? ["tools", "web"] : ["tools"];
    let outcome: { result: z.infer<S> } | { last: BetaMessage | null };
    try {
      outcome = await withProvider(needs, async (client, provider) => {
        // Streaming: research turns with web search can run for minutes, and the SDK
        // refuses long non-streaming requests. (Without eager input streaming, so the
        // strict submit schema keeps being enforced server-side.)
        const runner = client.beta.messages.toolRunner({
          stream: true,
          model,
          max_tokens: 32000,
          system: step.system,
          output_config: { effort: step.effort },
          // The system prompt and tools repeat on every turn of the loop: cache them.
          cache_control: { type: "ephemeral" },
          ...(provider === "anthropic" ? fallbackFor(model) : {}),
          tools: [...(step.tools ?? []), submitTool],
          tool_choice: { type: "auto" },
          max_iterations: step.maxIterations ?? 12,
          messages: [{ role: "user", content: step.prompt + reminder }],
        });
        let last: BetaMessage | null = null;
        for await (const stream of runner) {
          const message = await stream.finalMessage();
          last = message;
          await recordUsage(pricedModel(provider, provider === "kie" ? model : (message.model ?? model)), message.usage, step.task ?? "other");
          await emitToolEvents(message, submit.name, step.emit);
          for (const block of message.content) {
            if (block.type !== "tool_use" || block.name !== submit.name) continue;
            const parsed = submit.schema.safeParse(block.input);
            if (parsed.success) return { result: parsed.data as z.infer<S> };
          }
        }
        return { last };
      });
    } catch (err) {
      if (err instanceof Anthropic.APIError) throw new AgentError("api", `${err.status}: ${err.message}`);
      if (err instanceof Anthropic.AnthropicError) throw new AgentError("api", err.message);
      throw err;
    }
    if ("result" in outcome) return outcome.result;
    const last = outcome.last;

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
  task?: Task;
  /** Pictures to look at (video frames), each with a short label such as its time. */
  images?: { label: string; data: string; mediaType?: "image/jpeg" | "image/png" }[];
}): Promise<z.infer<S>> {
  let response;
  const content = input.images?.length
    ? [
        ...input.images.flatMap((im) => [
          { type: "text" as const, text: im.label },
          { type: "image" as const, source: { type: "base64" as const, media_type: im.mediaType ?? ("image/jpeg" as const), data: im.data } },
        ]),
        { type: "text" as const, text: input.prompt },
      ]
    : input.prompt;
  const model = modelFor(input.task);
  let provider = "anthropic" as Provider;
  try {
    response = await withProvider(input.images?.length ? ["format", "images"] : ["format"], (client, p) => {
      provider = p;
      return client.beta.messages.parse({
        model,
        max_tokens: 16000,
        system: input.system,
        output_config: { effort: input.effort, format: betaZodOutputFormat(input.schema) },
        cache_control: { type: "ephemeral" },
        ...(p === "anthropic" ? fallbackFor(model) : {}),
        messages: [{ role: "user", content }],
      });
    });
  } catch (err) {
    if (err instanceof Anthropic.APIError) throw new AgentError("api", `${err.status}: ${err.message}`);
    if (err instanceof Anthropic.AnthropicError) throw new AgentError("api", err.message);
    throw err;
  }
  await recordUsage(pricedModel(provider, provider === "kie" ? model : (response.model ?? model)), response.usage, input.task ?? "other");
  if (response.stop_reason === "refusal") throw new AgentError("refusal");
  if (response.stop_reason === "max_tokens") throw new AgentError("max_tokens");
  if (!response.parsed_output) throw new AgentError("no_result");
  return response.parsed_output as z.infer<S>;
}
