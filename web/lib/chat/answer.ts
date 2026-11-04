// Answers clicked on a question card in the chat. Starting questions and campaign picks are
// handled in code (no AI); a clarifying question from the chat agent is answered as a message.
import { prepareRound, RoundError } from "../agent/pipeline";
import { isRunning, type Run } from "../agent/schemas";
import { kickoffGuidance, type KickoffId } from "../kickoff";
import { getRun, updateRun } from "../store";
import { chatMessage } from "./message";
import type { ChoiceCard } from "./schemas";

export type ChoiceAnswer = { messageId: string; cardId: string; options: string[]; other?: string | null; skip?: boolean };
export class ChoiceError extends Error {}

const find = (run: Run, a: ChoiceAnswer) => {
  const m = run.chat?.find((x) => x.id === a.messageId);
  const card = m?.cards?.find((c): c is ChoiceCard => c.kind === "choice" && c.id === a.cardId);
  return card ?? null;
};

/** Returns background work to start (a new round, the chat agent's reply), if any. */
export async function answerChoice(runId: string, a: ChoiceAnswer): Promise<{ run: Run; work: (() => Promise<void>) | null; chat: boolean }> {
  const run = await getRun(runId);
  if (!run) throw new ChoiceError("not_found");
  const card = find(run, a);
  if (!card) throw new ChoiceError("not_found");
  const pl = run.locale === "pl";
  const other = a.other?.trim().slice(0, 500) || null;
  const chosen = card.options.filter((o) => a.options.includes(o.id));
  if (!a.skip && !chosen.length && !other) throw new ChoiceError("empty");
  if (!card.multi && chosen.length > 1) throw new ChoiceError("one_only");
  const words = a.skip ? (pl ? "Pominięte: agent ustawi sam" : "Skipped: the agent decides") : [...chosen.map((o) => o.label), ...(other ? [other] : [])].join(", ");
  const mark = (r: Run) => {
    const c = find(r, a);
    if (c) c.answered = words;
  };

  if (card.target === "kickoff") {
    const id = card.id as KickoffId;
    const answer = { option: chosen[0]?.id ?? null, text: other ?? chosen[0]?.label ?? "", ...(a.skip ? { skipped: true } : {}) };
    const next = await updateRun(runId, (r) => {
      r.kickoff = { answers: { ...(r.kickoff?.answers ?? {}), [id]: answer } };
      // The plan follows the answer if it's still being made (and the conversation settings use it).
      if (!a.skip) r.guidance.push({ round: r.round, kind: "answers", text: kickoffGuidance(id, answer, r.locale) });
      mark(r);
    });
    return { run: next, work: null, chat: false };
  }

  if (card.target === "campaigns") {
    if (isRunning(run.status)) throw new ChoiceError("busy");
    if (a.options.includes("none")) {
      const work = await prepareRound(runId, { mode: "nothing_fits" }).catch((e) => {
        throw e instanceof RoundError ? new ChoiceError(e.message) : e;
      });
      return { run: await updateRun(runId, mark), work, chat: false };
    }
    const all = a.options.includes("all");
    const ids = new Set(card.options.filter((o) => all || a.options.includes(o.id)).map((o) => o.id));
    let next = await updateRun(runId, (r) => {
      for (const c of r.campaigns) if (!c.archived && ids.has(c.id)) Object.assign(c, { vote: "up", reason: null });
      mark(r);
    });
    // "Other": a direction for new campaigns, like an instruction in the chat (liked ones stay).
    let work: (() => Promise<void>) | null = null;
    if (other) {
      work = await prepareRound(runId, { mode: "instruction", text: other, scope: "campaigns" }).catch((e) => {
        throw e instanceof RoundError ? new ChoiceError(e.message) : e;
      });
      next = (await getRun(runId))!;
    }
    return { run: next, work, chat: false };
  }

  // A clarifying question from the chat agent: the answer goes to it as the person's message.
  if (run.chatBusy) throw new ChoiceError("busy");
  const next = await updateRun(runId, (r) => {
    mark(r);
    r.chat = [...(r.chat ?? []), chatMessage("user", words)].slice(-200);
    r.chatBusy = true;
    r.chatActivity = [];
  });
  return { run: next, work: null, chat: true };
}
