// What changes from country to country, in one place: currency, the language of ad
// disclosures, which email law applies, and how fees compare to the US market.
// Rough on purpose (static exchange rates, regional fee levels): a starting point that the
// account's own data replaces as soon as it exists. Works for every country; unknown ones
// fall back to sensible defaults.

export type EmailLaw = "gdpr" | "uk_gdpr" | "can_spam" | "casl" | "spam_act" | "lgpd" | "generic";

/** Approximate value of one unit in USD (for limits and market estimates only, never for money that moves). */
export const USD_PER: Record<string, number> = {
  USD: 1, EUR: 1.08, GBP: 1.27, CHF: 1.13, PLN: 0.25, CZK: 0.043, HUF: 0.0028, RON: 0.22, BGN: 0.55,
  SEK: 0.095, NOK: 0.093, DKK: 0.145, ISK: 0.0072, UAH: 0.024, TRY: 0.03, RSD: 0.0092,
  CAD: 0.73, MXN: 0.055, BRL: 0.18, ARS: 0.001, CLP: 0.0011, COP: 0.00025, PEN: 0.27,
  AUD: 0.66, NZD: 0.6, JPY: 0.0067, KRW: 0.00073, CNY: 0.14, HKD: 0.13, TWD: 0.031, SGD: 0.74,
  INR: 0.012, IDR: 0.000062, THB: 0.028, PHP: 0.017, MYR: 0.21, VND: 0.00004, PKR: 0.0036, BDT: 0.0084,
  AED: 0.27, SAR: 0.27, QAR: 0.27, KWD: 3.25, ILS: 0.27, EGP: 0.02, MAD: 0.1,
  ZAR: 0.054, NGN: 0.00065, KES: 0.0077, GHS: 0.065,
};

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const EEA = [...EU, "IS", "LI", "NO"];
const EURO = ["AT", "BE", "HR", "CY", "EE", "FI", "FR", "DE", "GR", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PT", "SK", "SI", "ES"];

const CURRENCY_OF: Record<string, string> = {
  US: "USD", GB: "GBP", CH: "CHF", LI: "CHF", PL: "PLN", CZ: "CZK", HU: "HUF", RO: "RON", BG: "BGN", SE: "SEK", NO: "NOK", DK: "DKK", IS: "ISK",
  UA: "UAH", TR: "TRY", RS: "RSD", CA: "CAD", MX: "MXN", BR: "BRL", AR: "ARS", CL: "CLP", CO: "COP", PE: "PEN", AU: "AUD", NZ: "NZD",
  JP: "JPY", KR: "KRW", CN: "CNY", HK: "HKD", TW: "TWD", SG: "SGD", IN: "INR", ID: "IDR", TH: "THB", PH: "PHP", MY: "MYR", VN: "VND",
  PK: "PKR", BD: "BDT", AE: "AED", SA: "SAR", QA: "QAR", KW: "KWD", IL: "ILS", EG: "EGP", MA: "MAD", ZA: "ZAR", NG: "NGN", KE: "KES", GH: "GHS",
  ...Object.fromEntries(EURO.map((c) => [c, "EUR"])),
};

/** Fee level of creators compared with the US (1.0): a rough regional factor for market estimates. */
function feeFactor(country: string) {
  if (["US", "CA", "AU", "GB", "IE", "CH", "NO", "SE", "DK", "IS", "LU", "AE", "QA", "SG", "NZ"].includes(country)) return 1;
  if (["DE", "AT", "NL", "BE", "FR", "FI", "JP", "KR", "HK", "IL", "SA", "KW", "TW"].includes(country)) return 0.8;
  if (["IT", "ES", "PT", "GR", "CY", "MT", "SI"].includes(country)) return 0.6;
  if (["PL", "CZ", "SK", "HU", "EE", "LV", "LT", "HR", "RO", "BG", "RS", "TR", "CN", "MY"].includes(country)) return 0.35;
  if (["BR", "MX", "AR", "CL", "CO", "PE", "TH", "ZA", "UA"].includes(country)) return 0.3;
  if (["IN", "ID", "PH", "VN", "PK", "BD", "EG", "MA", "NG", "KE", "GH"].includes(country)) return 0.2;
  return 0.5;
}

function emailLaw(country: string): EmailLaw {
  if (country === "GB") return "uk_gdpr";
  if (EEA.includes(country) || country === "CH") return "gdpr";
  if (country === "US") return "can_spam";
  if (country === "CA") return "casl";
  if (country === "AU") return "spam_act";
  if (country === "BR") return "lgpd";
  return "generic";
}

/** Ad-disclosure hashtags creators use in a language (the platform's "paid partnership" label counts everywhere). */
const DISCLOSURE: Record<string, string[]> = {
  en: ["#ad", "#sponsored"], pl: ["#reklama", "#współpracareklamowa"], de: ["#anzeige", "#werbung"], fr: ["#publicité", "#partenariat"],
  es: ["#publicidad", "#patrocinado"], it: ["#adv", "#pubblicità"], pt: ["#publi", "#publicidade"], nl: ["#advertentie", "#reclame"],
  sv: ["#reklam", "#annons"], da: ["#reklame", "#annonce"], no: ["#reklame", "#annonse"], nb: ["#reklame", "#annonse"], fi: ["#mainos", "#kaupallinenyhteistyö"],
  cs: ["#reklama", "#spolupráce"], sk: ["#reklama", "#spolupráca"], hu: ["#reklám", "#hirdetés"], ro: ["#publicitate", "#reclama"], el: ["#διαφήμιση"],
  tr: ["#reklam", "#işbirliği"], ru: ["#реклама"], uk: ["#реклама"], ja: ["#PR", "#広告"], ko: ["#광고", "#협찬"], zh: ["#广告", "#合作"],
  ar: ["#إعلان"], he: ["#פרסומת"], id: ["#iklan"], th: ["#โฆษณา"], vi: ["#quảngcáo"], hi: ["#ad", "#sponsored"],
};

export const disclosureFor = (language: string | null | undefined) => DISCLOSURE[(language ?? "en").toLowerCase().slice(0, 2)] ?? DISCLOSURE.en;

/** The home country of a currency, to pick a market when only the currency is known. */
export function homeCountry(currency: string) {
  const c = currency.toUpperCase();
  if (c === "EUR") return "DE";
  if (c === "USD") return "US";
  return Object.entries(CURRENCY_OF).find(([, cur]) => cur === c)?.[0] ?? "US";
}

export type Market = { country: string; currency: string; law: EmailLaw; feeFactor: number; disclosure: string[] };

export function marketOf(country: string | null | undefined, language?: string | null): Market {
  const c = (country ?? "US").toUpperCase();
  return { country: c, currency: CURRENCY_OF[c] ?? "USD", law: emailLaw(c), feeFactor: feeFactor(c), disclosure: disclosureFor(language) };
}

/** Converts an amount between currencies at the rough static rate; null when a currency is unknown. */
export function convert(amount: number, from: string, to: string) {
  const a = USD_PER[from.toUpperCase()];
  const b = USD_PER[to.toUpperCase()];
  if (!a || !b) return null;
  return (amount * a) / b;
}

/** A round amount in a currency: steps of 50 for most, of 1 000 for currencies with small units. */
export function roundMoney(amount: number, currency: string) {
  const usd = USD_PER[currency.toUpperCase()] ?? 1;
  const step = usd < 0.01 ? 1000 : usd < 0.1 ? 100 : 50;
  return Math.max(step, Math.round(amount / step) * step);
}

/** Email laws that require the sender's postal address in a first commercial email. */
export const NEEDS_POSTAL_ADDRESS: EmailLaw[] = ["can_spam", "casl"];
