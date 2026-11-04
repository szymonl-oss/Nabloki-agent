// What a creator gets (a parcel, a visit, digital access, an event invitation or only a fee)
// and what success means for the brand (sales, sign-ups/bookings, reach). Pure: decides
// which production steps a collaboration has, and the words used in emails and contracts.
import type { BrandProfile } from "./agent/schemas";
import type { OutreachSettings } from "./outreach/schemas";
import type { Production } from "./production/schemas";

export type Reward = NonNullable<OutreachSettings["reward"]>;
export type Goal = NonNullable<OutreachSettings["goal"]>;
export const REWARDS: Reward[] = ["product", "visit", "digital", "event", "cash"];
export const GOALS: Goal[] = ["sales", "signups", "reach"];

/** Campaigns made before rewards existed shipped a parcel. */
export const rewardOf = (s: Pick<OutreachSettings, "reward">): Reward => s.reward ?? "product";
export const goalOf = (s: Pick<OutreachSettings, "goal" | "reward">): Goal => s.goal ?? (rewardOf(s) === "product" ? "sales" : rewardOf(s) === "event" ? "reach" : "signups");

/** The agent's first guess from the brand analysis; the person confirms it in the settings. */
export function suggestedFor(brand: Pick<BrandProfile, "businessType">): { reward: Reward; goal: Goal } {
  switch (brand.businessType) {
    case "local_service":
      return { reward: "visit", goal: "signups" };
    case "digital":
      return { reward: "digital", goal: "signups" };
    case "events":
      return { reward: "event", goal: "reach" };
    case "other":
      return { reward: "cash", goal: "reach" };
    default:
      return { reward: "product", goal: "sales" };
  }
}

/** Only a parcel needs an address and shipping. */
export const needsShipping = (s: Pick<OutreachSettings, "reward">) => rewardOf(s) === "product";

/** Whether what the creator must give us first is in: an address for a parcel, a chosen time for a visit. */
export function detailsReady(p: Production, s: Pick<OutreachSettings, "reward">) {
  const r = rewardOf(s);
  if (r === "product") return Boolean(p.address);
  if (r === "visit") return Boolean(p.booking?.slot);
  return true;
}

const fmtSlot = (slot: string, locale: string) => {
  const d = new Date(slot);
  return Number.isNaN(d.getTime()) ? slot : d.toLocaleString(locale === "pl" ? "pl-PL" : "en-GB", { weekday: "short", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
};
export const slotLabel = fmtSlot;

/** The offered visit times still in the future, soonest first. */
export const openSlots = (s: Pick<OutreachSettings, "slots">, now = Date.now()) => [...(s.slots ?? [])].filter((x) => Date.parse(x) > now).sort();

/**
 * Visit times the agent suggests so a visit campaign can start at once: weekday evenings
 * (Tue–Thu, 18:00 local) from three days on, one per creator and a spare. The person removes
 * the ones that don't suit before starting.
 */
export function proposeSlots(count: number, now = new Date()) {
  const want = Math.min(8, Math.max(2, count + 1));
  const out: string[] = [];
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3, 18, 0);
  while (out.length < want) {
    if ([2, 3, 4].includes(d.getDay())) {
      const p = (n: number) => String(n).padStart(2, "0");
      out.push(`${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T18:00`);
    }
    d.setDate(d.getDate() + 1);
  }
  return out;
}

/** Offered times nobody else has booked yet (one creator per time, like one chair at a salon). */
export function freeSlots(s: Pick<OutreachSettings, "slots">, deals: { id: string; production?: Production }[], forDealId: string | null, now = Date.now()) {
  const taken = new Set(deals.filter((d) => d.id !== forDealId).map((d) => d.production?.booking?.slot).filter(Boolean));
  return openSlots(s, now).filter((x) => !taken.has(x));
}

/** What the creator gets, in the creator's language, for the contract and the emails. */
export function rewardText(s: Pick<OutreachSettings, "reward" | "facts">, p: Production | null | undefined, products: string, lang: string) {
  const pl = lang === "pl";
  const where = s.facts?.where ? ` (${s.facts.where})` : "";
  switch (rewardOf(s)) {
    case "visit":
      return p?.booking ? (pl ? `wizyta ${fmtSlot(p.booking.slot, lang)}${where}` : `a visit on ${fmtSlot(p.booking.slot, lang)}${where}`) : pl ? `wizyta${where}` : `a visit${where}`;
    case "digital":
      return pl ? `dostęp: ${products || "konto w usłudze"}` : `access: ${products || "an account"}`;
    case "event":
      return pl ? `zaproszenie na wydarzenie${s.facts?.when ? ` ${s.facts.when}` : ""}${where}` : `an event invitation${s.facts?.when ? ` ${s.facts.when}` : ""}${where}`;
    case "cash":
      return "—";
    default:
      return products || "—";
  }
}

/** What the agent asks for right after the agreement, for the details-request email. */
export function detailsAsk(s: Pick<OutreachSettings, "reward" | "slots">, lang: string, now = Date.now(), free?: string[]) {
  const pl = lang === "pl";
  const r = rewardOf(s);
  if (r === "product") return pl ? "adres do wysyłki produktów i datę, kiedy chcesz opublikować materiał" : "a shipping address for the products and the date you'd like to publish";
  if (r === "visit") {
    const slots = (free ?? openSlots(s, now)).slice(0, 6).map((x) => `• ${fmtSlot(x, lang)}`).join("\n");
    return pl ? `który termin wizyty Ci pasuje:\n${slots}\n(i kiedy chcesz opublikować materiał)` : `which visit time suits you:\n${slots}\n(and when you'd like to publish)`;
  }
  return pl ? "datę, kiedy chcesz opublikować materiał" : "the date you'd like to publish";
}

/** Matches what a creator wrote ("pasuje mi 20.11 o 18") to one of the offered slots. */
export function matchSlot(text: string | null | undefined, s: Pick<OutreachSettings, "slots">, now = Date.now(), free?: string[]) {
  if (!text) return null;
  const open = free ?? openSlots(s, now);
  const exact = open.find((x) => text.includes(x));
  if (exact) return exact;
  for (const x of open) {
    const d = new Date(x);
    const day = d.getDate();
    const month = d.getMonth() + 1;
    const hour = d.getHours();
    const dayRe = new RegExp(`(^|\\D)0?${day}[./-]0?${month}(\\D|$)|${d.toISOString().slice(0, 10)}`);
    const hourRe = new RegExp(`(^|\\D)0?${hour}([:.]\\d{2})?(\\D|$)`);
    if (dayRe.test(text) && (open.filter((y) => new Date(y).toDateString() === d.toDateString()).length === 1 || hourRe.test(text.replace(dayRe, " ")))) return x;
  }
  return null;
}
