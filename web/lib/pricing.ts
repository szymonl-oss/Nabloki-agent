import type { Locale } from "@/i18n/routing";

// TODO(pricing): placeholder early-access prices, net of VAT. Replace with final numbers.
export const pricing: Record<Locale, { currency: string; monthly: [number, number, number] }> = {
  pl: { currency: "PLN", monthly: [990, 2490, 5990] },
  en: { currency: "EUR", monthly: [229, 579, 1390] },
};

/** Yearly billing = 10 months paid for 12, shown as a monthly equivalent. */
export function yearlyMonthly(monthly: number) {
  return Math.round((monthly * 10) / 12);
}

export const POPULAR_PLAN = 1;
