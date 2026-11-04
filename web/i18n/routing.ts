import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // Polish and English for now. German, Spanish, French, Italian, Portuguese and Dutch are
  // ready in messages/ (landing, creator hub, client page; the rest via `npm run translate`):
  // add them here to switch them on.
  locales: ["pl", "en"],
  defaultLocale: "pl",
});

export type Locale = (typeof routing.locales)[number];
