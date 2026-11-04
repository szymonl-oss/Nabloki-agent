import type { Locale } from "@/i18n/routing";

// Plans by number of agency clients: Studio (up to 5), Agency (up to 20), Network (no limit).
// TODO(pricing): placeholder early-access prices, net of VAT. Replace with final numbers.
export const pricing: Record<Locale, { currency: string; monthly: [number, number, number] }> & Record<string, { currency: string; monthly: [number, number, number] }> = {
  pl: { currency: "PLN", monthly: [1490, 3490, 7990] },
  en: { currency: "EUR", monthly: [349, 799, 1890] },
  de: { currency: "EUR", monthly: [349, 799, 1890] },
  es: { currency: "EUR", monthly: [349, 799, 1890] },
  fr: { currency: "EUR", monthly: [349, 799, 1890] },
  it: { currency: "EUR", monthly: [349, 799, 1890] },
  pt: { currency: "EUR", monthly: [349, 799, 1890] },
  nl: { currency: "EUR", monthly: [349, 799, 1890] },
};

// The Brand plan: one company running its own campaigns.
// TODO(pricing): placeholder early-access price, net of VAT. Replace with the final number.
export const brandPricing: Record<Locale, { currency: string; monthly: number }> & Record<string, { currency: string; monthly: number }> = {
  pl: { currency: "PLN", monthly: 490 },
  en: { currency: "EUR", monthly: 119 },
  de: { currency: "EUR", monthly: 119 },
  es: { currency: "EUR", monthly: 119 },
  fr: { currency: "EUR", monthly: 119 },
  it: { currency: "EUR", monthly: 119 },
  pt: { currency: "EUR", monthly: 119 },
  nl: { currency: "EUR", monthly: 119 },
};

/** Yearly billing = 10 months paid for 12, shown as a monthly equivalent. */
export function yearlyMonthly(monthly: number) {
  return Math.round((monthly * 10) / 12);
}

export const POPULAR_PLAN = 1;
