// The campaign's starting questions, worked out in code (no AI): only what the brief doesn't
// already say, at most three, each with answers to click. Pure: runs in the browser too.
import type { BrandProfile, Run } from "./agent/schemas";
import type { ChoiceCard } from "./chat/schemas";
import { budgetFromBrief } from "./outreach/policy";
import { suggestedFor, type Goal, type Reward } from "./rewards";

export type KickoffId = "budget" | "reward" | "goal";
export type KickoffAnswer = { option: string | null; text: string; skipped?: boolean };
export type Kickoff = { answers: Partial<Record<KickoffId, KickoffAnswer>> };

const REWARD_WORDS = /paczk|wy[sś]l|wysy[lł]|barter|wizyt|kolacj|zabieg|nocleg|bilet|zaprosz|dost[eę]p|wynagrodz|p[lł]atn|gift|parcel|ship|visit|dinner|ticket|invit|access code|paid|fee/i;
const GOAL_WORDS = /sprzeda|zam[oó]wie|zapis|rezerwac|pobra|instalac|zasi[eę]g|rozpoznawal|[sś]wiadomo[sś]|sales|orders|sign-?ups|bookings|downloads|installs|reach|awareness/i;

/** Budget ranges in the campaign's currency (upper bound; null: above the last one). */
function budgetSteps(currency: string): number[] {
  if (currency === "PLN") return [2000, 5000, 15000];
  if (["CZK", "HUF", "JPY", "INR", "SEK", "NOK", "DKK"].includes(currency)) return currency === "CZK" ? [12000, 30000, 90000] : [5000, 15000, 50000];
  return [500, 1500, 5000];
}
const short = (n: number, pl: boolean) => (n >= 1000 ? `${(n / 1000).toLocaleString(pl ? "pl-PL" : "en-GB")}${pl ? " tys." : "k"}` : String(n));
/** "2–5 tys.", "500–1.5k": one unit for the whole range when both ends are in thousands. */
const range = (a: number, b: number, pl: boolean) => (pl && a >= 1000 ? `${(a / 1000).toLocaleString("pl-PL")}–${short(b, pl)}` : `${short(a, pl)}–${short(b, pl)}`);

const REWARD_LABEL: Record<Reward, [string, string]> = {
  product: ["Produkt w paczce", "A product by post"],
  visit: ["Wizyta (np. kolacja, zabieg, nocleg)", "A visit (e.g. dinner, treatment, stay)"],
  digital: ["Dostęp (aplikacja, konto)", "Access (app, account)"],
  event: ["Zaproszenie na wydarzenie", "An event invitation"],
  cash: ["Tylko wynagrodzenie", "A fee only"],
};
const GOAL_LABEL: Record<Goal, [string, string]> = {
  sales: ["Sprzedaż", "Sales"],
  signups: ["Zapisy, rezerwacje, pobrania", "Sign-ups, bookings, downloads"],
  reach: ["Zasięg (ile osób zobaczy)", "Reach (how many people see it)"],
};

export function kickoffQuestions(brief: string, currency: string, locale: "pl" | "en"): ChoiceCard[] {
  const pl = locale === "pl";
  const out: ChoiceCard[] = [];
  if (!budgetFromBrief(brief)) {
    const [a, b, c] = budgetSteps(currency);
    const cur = currency === "PLN" ? "zł" : currency;
    out.push({
      kind: "choice",
      id: "budget",
      target: "kickoff",
      title: pl ? "Jaki budżet na całą kampanię?" : "What's the budget for the whole campaign?",
      options: [
        { id: `max:${a}`, label: pl ? `do ${short(a, pl)} ${cur}` : `up to ${short(a, pl)} ${cur}` },
        { id: `max:${b}`, label: `${range(a, b, pl)} ${cur}` },
        { id: `max:${c}`, label: `${range(b, c, pl)} ${cur}` },
        { id: "open", label: pl ? `ponad ${short(c, pl)} ${cur}` : `over ${short(c, pl)} ${cur}` },
      ],
      other: true,
      skip: true,
    });
  }
  if (!REWARD_WORDS.test(brief)) {
    out.push({
      kind: "choice",
      id: "reward",
      target: "kickoff",
      title: pl ? "Co dostaje twórca?" : "What does the creator get?",
      options: (Object.keys(REWARD_LABEL) as Reward[]).map((r) => ({ id: r, label: REWARD_LABEL[r][pl ? 0 : 1] })),
      recommendFrom: "reward",
      other: true,
      skip: true,
    });
  }
  if (!GOAL_WORDS.test(brief)) {
    out.push({
      kind: "choice",
      id: "goal",
      target: "kickoff",
      title: pl ? "Co jest dla Ciebie sukcesem?" : "What counts as success?",
      options: (Object.keys(GOAL_LABEL) as Goal[]).map((g) => ({ id: g, label: GOAL_LABEL[g][pl ? 0 : 1] })),
      recommendFrom: "goal",
      other: false,
      skip: true,
    });
  }
  return out;
}

/** The agent's suggestion for a question, from what the brand is (once analysed). */
export function recommendedFor(card: Pick<ChoiceCard, "recommended" | "recommendFrom">, brand: Pick<BrandProfile, "businessType"> | null | undefined) {
  if (card.recommended) return card.recommended;
  if (!card.recommendFrom || !brand) return null;
  const s = suggestedFor({ businessType: brand.businessType ?? "physical_product" });
  return card.recommendFrom === "reward" ? s.reward : s.goal;
}

/** One sentence for the plan's guidance, so campaigns and creators follow the answer. */
export function kickoffGuidance(id: KickoffId, answer: KickoffAnswer, locale: "pl" | "en") {
  const pl = locale === "pl";
  const label = { budget: pl ? "Budżet na całą kampanię" : "Budget for the whole campaign", reward: pl ? "Twórca dostaje" : "The creator gets", goal: pl ? "Sukces to" : "Success means" }[id];
  return `${label}: ${answer.text}`;
}

/** What the answers mean for the conversation settings (fees, reward, goal). */
export function kickoffSettings(run: Pick<Run, "kickoff">): { budget?: { amount: number; currency: string | null } | null; reward?: Reward; goal?: Goal } {
  const a = run.kickoff?.answers ?? {};
  const out: { budget?: { amount: number; currency: string | null } | null; reward?: Reward; goal?: Goal } = {};
  const b = a.budget;
  if (b && !b.skipped) {
    if (b.option?.startsWith("max:")) out.budget = { amount: Number(b.option.slice(4)), currency: null };
    else if (b.option === "open") out.budget = null;
    else out.budget = budgetFromBrief(`budżet ${b.text}`) ?? undefined;
  }
  if (a.reward && !a.reward.skipped && a.reward.option && a.reward.option in REWARD_LABEL) out.reward = a.reward.option as Reward;
  if (a.goal && !a.goal.skipped && a.goal.option && a.goal.option in GOAL_LABEL) out.goal = a.goal.option as Goal;
  return out;
}
