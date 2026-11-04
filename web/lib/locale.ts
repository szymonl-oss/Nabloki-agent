import { z } from "zod";

/**
 * The language for what Nabloki writes to the person (emails, the agent's descriptions):
 * Polish or English. Any interface language is accepted; others get English.
 */
export const contentLocale = (fallback: "pl" | "en" = "pl") =>
  z
    .string()
    .max(8)
    .optional()
    .transform((v): "pl" | "en" => (v === undefined ? fallback : v.toLowerCase().startsWith("pl") ? "pl" : "en"));

/** The interface languages switched on (i18n/routing.ts). */
export const UI_LOCALES = ["pl", "en"] as const;
export type UiLocale = (typeof UI_LOCALES)[number];
/** The interface language exactly as chosen (one of ours), for links and first emails. */
export const uiLocaleOf = (v: string | null | undefined): UiLocale => (UI_LOCALES as readonly string[]).find((l) => v?.toLowerCase().startsWith(l)) as UiLocale | undefined ?? "en";
