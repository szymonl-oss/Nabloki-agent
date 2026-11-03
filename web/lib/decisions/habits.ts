// What the person usually chooses for a kind of decision. After 4 of the last 5 choices are
// the same, that option becomes the recommended button, saying so on the card. The person sees
// these habits in the settings and can reset any of them; nothing is ever decided for them.
import { kvGet, kvSet } from "../kv";

import { KEEP, type Habits } from "./usual";

export type { Habit, Habits } from "./usual";
export { usualChoice } from "./usual";



export const habitsFor = async (workspaceId: string | undefined | null) => (workspaceId ? ((await kvGet<Habits>("habits", workspaceId)) ?? {}) : {});

export async function recordChoice(workspaceId: string, key: string, label: string, option: string, optionLabel: string) {
  const habits = await habitsFor(workspaceId);
  const h = habits[key] ?? { label, choices: [] };
  habits[key] = { label, choices: [...h.choices, { option, label: optionLabel, at: new Date().toISOString() }].slice(-KEEP) };
  await kvSet("habits", workspaceId, habits);
}

export async function resetHabit(workspaceId: string, key: string | null) {
  const habits = await habitsFor(workspaceId);
  if (key) delete habits[key];
  await kvSet("habits", workspaceId, key ? habits : {});
}

