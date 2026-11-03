// Turns a person's edits of the agent's texts into short house-style notes the agent
// follows next time. The notes are visible and editable in the settings.
import { getRun, updateRun } from "../store";
import type { OutreachEngine } from "./engine";

const MAX_NOTES = 20;

export async function learnFromEdits(runId: string, engine: OutreachEngine) {
  const run = await getRun(runId);
  const edits = run?.outreach?.edits?.filter((e) => !e.learned) ?? [];
  if (!run || !edits.length) return;
  const notes: string[] = [];
  for (const e of edits.slice(0, 3)) {
    const note = await engine.styleNote({ before: e.before, after: e.after, locale: run.locale }).catch(() => null);
    if (note) notes.push(note.slice(0, 200));
  }
  await updateRun(runId, (r) => {
    const o = r.outreach!;
    for (const e of o.edits ?? []) if (edits.slice(0, 3).some((x) => x.at === e.at && x.before === e.before)) e.learned = true;
    const have = new Set((o.settings.styleNotes ?? []).map((n) => n.toLowerCase()));
    const fresh = notes.filter((n) => !have.has(n.toLowerCase()));
    if (fresh.length) o.settings.styleNotes = [...(o.settings.styleNotes ?? []), ...new Set(fresh)].slice(-MAX_NOTES);
  });
}
