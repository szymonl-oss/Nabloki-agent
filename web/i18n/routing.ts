import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // Texts not yet translated into a language fall back to English (i18n/request.ts).
  locales: ["pl", "en", "de", "es", "fr", "it", "pt", "nl"],
  defaultLocale: "pl",
});

export type Locale = (typeof routing.locales)[number];
