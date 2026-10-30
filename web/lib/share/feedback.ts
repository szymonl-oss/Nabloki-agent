import type { Run } from "../agent/schemas";
import { notify } from "../notify";
import { getRun, updateRun } from "../store";
import type { ShareLink } from "./index";
import { canRate } from "./view";

export type ClientFeedbackInput = { kind: "campaign" | "creator"; id: string; vote: "up" | "down" | null; comment: string | null };

const NOTIFY_EVERY_MS = 15 * 60 * 1000;

/** Saves the client's 👍/👎 and comment. Returns null when the item isn't on their page. */
export async function recordClientFeedback(share: ShareLink, input: ClientFeedbackInput): Promise<Run | null> {
  const before = await getRun(share.runId);
  if (!before || !canRate(before, input.kind, input.id)) return null;
  const now = new Date().toISOString();
  const run = await updateRun(share.runId, (r) => {
    const list = input.kind === "campaign" ? r.campaigns : r.creators;
    const item = list.find((x) => x.id === input.id)!;
    item.clientFeedback = { vote: input.vote, comment: input.comment?.trim() || null, at: now };
  });

  // The negotiator's tick already sends digests (with this item) when it runs; otherwise tell the agency here.
  const last = run.clientNotifiedAt ? Date.parse(run.clientNotifiedAt) : 0;
  if (!run.outreach && Date.now() - last > NOTIFY_EVERY_MS) {
    await updateRun(run.id, (r) => {
      r.clientNotifiedAt = now;
    });
    const pl = run.locale === "pl";
    await notify(run, [{ key: `client:${now}`, text: pl ? "Klient zostawił uwagi na stronie akceptacji" : "Your client left feedback on the approval page" }], `/app/${run.id}?tab=client`).catch(
      (err) => console.error("client feedback notification failed", err),
    );
  }
  return run;
}
