import { randomUUID } from "node:crypto";
import { AgentError } from "../agent/engine";
import { isDemoMode } from "../agent/pipeline";
import { getRun, updateRun } from "../store";
import { claudeReply } from "./orchestrator";
import { demoReply } from "./demo";
import type { ChatCard, ChatMessage } from "./schemas";
import type { ToolContext } from "./tools";

const MAX_CHAT = 200;

export function chatMessage(role: ChatMessage["role"], text: string, cards?: ChatCard[]): ChatMessage {
  return { id: randomUUID().slice(0, 12), role, text, at: new Date().toISOString(), ...(cards?.length ? { cards } : {}) };
}

/** Answers the latest message, then starts any work the tools queued (new rounds…). */
export async function handleChat(runId: string, origin?: string) {
  const run = await getRun(runId);
  if (!run) return;
  const ctx: ToolContext = { runId, locale: run.locale, work: [], cards: [], origin };
  let text: string;
  try {
    text = run.demo || isDemoMode() ? await demoReply(run, ctx) : await claudeReply(run, ctx);
  } catch (err) {
    console.error(`chat ${runId} failed:`, err);
    const code = err instanceof AgentError ? err.code : "unexpected";
    text = run.locale === "pl" ? `Nie udało mi się tego zrobić (${code}). Spróbuj inaczej sformułować polecenie.` : `I couldn't do that (${code}). Try phrasing it differently.`;
  }
  await updateRun(runId, (r) => {
    r.chat = [...(r.chat ?? []), chatMessage("agent", text, ctx.cards)].slice(-MAX_CHAT);
    r.chatBusy = false;
  });
  for (const work of ctx.work) await work();
}
