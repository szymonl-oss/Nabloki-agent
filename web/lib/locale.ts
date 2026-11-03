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
