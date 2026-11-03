// Approving a pack of similar decisions the person reviewed together. The server builds
// the decisions again and only takes keys that are still waiting and belong to the pack,
// so something that must be decided one by one can never slip in.
import { ActionError, applyAction, rememberForUndo } from "../outreach/actions";
import { getRun } from "../store";
import { decisionsFor, type Decision } from "./index";

export type BatchName = NonNullable<Decision["batch"]>;
export const BATCHES: BatchName[] = ["start", "routine", "contracts", "payments"];

/** The option a pack applies: the recommended "yes" of each item, never an edit. */
const PACK_OPTION: Record<BatchName, string> = { start: "approve", routine: "approve", contracts: "approve", payments: "paid" };

export async function approveBatch(runId: string, batch: BatchName, keys: string[], actor: string) {
  const run = await getRun(runId);
  if (!run) throw new ActionError("not_found");
  const waiting = new Map(decisionsFor(run, { locale: run.locale }).map((d) => [d.key, d]));
  // The whole pack can be undone for a few seconds, like a single decision.
  const undo = await rememberForUndo(run, keys.map((k) => waiting.get(k)?.dealId).filter((x): x is string => Boolean(x)), actor);
  const done: string[] = [];
  const skipped: string[] = [];
  for (const key of keys) {
    const d = waiting.get(key);
    const option = d?.batch === batch ? d.options.find((o) => o.id === PACK_OPTION[batch]) : undefined;
    if (!option) {
      skipped.push(key);
      continue;
    }
    try {
      for (const a of option.actions) await applyAction(runId, a, actor, { batch });
      done.push(key);
    } catch (err) {
      if (!(err instanceof ActionError)) throw err;
      skipped.push(key);
    }
  }
  return { done, skipped, undo };
}
