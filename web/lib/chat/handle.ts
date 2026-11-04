import { randomUUID } from "node:crypto";
import { withUsageScope } from "../agent/usage";
import { AgentError } from "../agent/engine";
import { reportError } from "../monitoring";
import { isDemoMode } from "../agent/pipeline";
import { getRun, updateRun } from "../store";
import { claudeReply } from "./orchestrator";
import { demoReply } from "./demo";
import type { ChatCard, ChatMessage } from "./schemas";
import { recordStep, type ToolContext } from "./tools";

// Demo: the steps take a moment, like the real agent, so the live progress is visible.
const demoPause = () => new Promise<void>((r) => setTimeout(r, Number(process.env.NABLOKI_DEMO_DELAY_MS ?? 450)));

const MAX_CHAT = 200;

export function chatMessage(role: ChatMessage["role"], text: string, cards?: ChatCard[]): ChatMessage {
  return { id: randomUUID().slice(0, 12), role, text, at: new Date().toISOString(), ...(cards?.length ? { cards } : {}) };
}

/** Answers the latest message, then starts any work the tools queued (new rounds…). */
export async function handleChat(runId: string, origin?: string) {
  const owner = await getRun(runId);
  return withUsageScope(owner?.workspaceId, () => handleChatCounted(runId, origin), owner?.writeIn);
}

async function handleChatCounted(runId: string, origin?: string) {
  const run = await getRun(runId);
  if (!run) return;
  const demo = run.demo || isDemoMode();
  const personText = [...(run.chat ?? [])].reverse().find((m) => m.role === "user")?.text ?? "";
  const ctx: ToolContext = { runId, locale: run.locale, work: [], cards: [], origin, pace: demo ? demoPause : undefined, personText };
  await recordStep(ctx, run.locale === "pl" ? "Czytam polecenie" : "Reading your instruction");
  let text: string;
  try {
    text = demo ? await demoReply(run, ctx) : await claudeReply(run, ctx);
  } catch (err) {
    reportError(err, { where: "chat", runId });
    const code = err instanceof AgentError ? err.code : "unexpected";
    text = run.locale === "pl" ? `Nie udało mi się tego zrobić (${code}). Spróbuj inaczej sformułować polecenie.` : `I couldn't do that (${code}). Try phrasing it differently.`;
  }
  await updateRun(runId, (r) => {
    const steps = (r.chatActivity ?? []).map((s) => s.text);
    r.chat = [...(r.chat ?? []), { ...chatMessage("agent", text, ctx.cards), ...(steps.length > 1 ? { steps } : {}) }].slice(-MAX_CHAT);
    r.chatBusy = false;
    r.chatActivity = null;
  });
  for (const work of ctx.work) await work();
}
