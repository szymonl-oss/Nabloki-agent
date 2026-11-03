// The pure part of the person's habits (lib/decisions/habits): usable in the browser too.

export type Habit = { label: string; choices: { option: string; label: string; at: string }[] };
export type Habits = Record<string, Habit>;

export const KEEP = 5;

/** The option chosen in at least 4 of the last 5 decisions of this kind, if any. */
export function usualChoice(h: Habit | undefined): { option: string; label: string; n: number; of: number } | null {
  if (!h || h.choices.length < 4) return null;
  const last = h.choices.slice(-KEEP);
  const counts = new Map<string, number>();
  for (const c of last) counts.set(c.option, (counts.get(c.option) ?? 0) + 1);
  const [option, n] = [...counts].sort((a, b) => b[1] - a[1])[0];
  if (n < 4) return null;
  return { option, label: last.filter((c) => c.option === option).at(-1)!.label, n, of: last.length };
}
