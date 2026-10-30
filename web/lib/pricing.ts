import type { Locale } from "@/i18n/routing";

// Plans by number of agency clients: Studio (up to 5), Agency (up to 20), Network (no limit).
// TODO(pricing): placeholder early-access prices, net of VAT. Replace with final numbers.
export const pricing: Record<Locale, { currency: string; monthly: [number, number, number] }> = {
  pl: { currency: "PLN", monthly: [1490, 3490, 7990] },
  en: { currency: "EUR", monthly: [349, 799, 1890] },
};

/** Yearly billing = 10 months paid for 12, shown as a monthly equivalent. */
export function yearlyMonthly(monthly: number) {
  return Math.round((monthly * 10) / 12);
}

export const POPULAR_PLAN = 1;
