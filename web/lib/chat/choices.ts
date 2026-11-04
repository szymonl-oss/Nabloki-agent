// Question cards the agent adds to the chat by itself (pure).
import type { Campaign } from "../agent/schemas";
import type { ChoiceCard } from "./schemas";

const oneLine = (s: string, max = 90) => {
  const first = s.split(/(?<=[.!?])\s/)[0] ?? s;
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
};

/** "Based on your brand I propose 4 campaigns. Which fit?" — the plan's campaigns, to tick. */
export function campaignsCard(campaigns: Campaign[], round: number, locale: "pl" | "en"): { text: string; card: ChoiceCard } | null {
  const active = campaigns.filter((c) => !c.archived && c.vote !== "down");
  if (!active.length) return null;
  const pl = locale === "pl";
  const fresh = active.filter((c) => c.round === round && c.vote !== "up");
  return {
    text: pl
      ? `Na bazie Twojej marki proponuję ${active.length === 1 ? "kampanię" : `${active.length} kampanie`}. Szczegóły są w „Podglądzie”. Które Ci pasują?`
      : `Based on your brand I propose ${active.length === 1 ? "a campaign" : `${active.length} campaigns`}. Details are under “Preview”. Which fit?`,
    card: {
      kind: "choice",
      id: `campaigns:${round}`,
      target: "campaigns",
      title: pl ? "Które kampanie Ci pasują?" : "Which campaigns fit?",
      options: [
        ...active.map((c) => ({ id: c.id, label: c.name, hint: oneLine(c.insight || c.mechanic) })),
        { id: "all", label: pl ? "Wszystkie pasują" : "All of them" },
        { id: "none", label: pl ? "Żadna, pokaż inne" : "None, show others" },
      ],
      recommended: (fresh[0] ?? active[0]).id,
      multi: true,
      other: true,
      skip: false,
    },
  };
}
