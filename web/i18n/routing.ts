import { defineRouting } from "next-intl/routing";

export const routing = defineRouting({
  // Polish and English for now. German, Spanish, French, Italian, Portuguese and Dutch are
  // ready in messages/ (landing, creator hub, client page; the rest via `npm run translate`):
  // add them here to switch them on.
  locales: ["pl", "en"],
  // No language menu: "/" follows the browser's language, anything we don't speak gets English.
  // No cookie either, so it never sticks to an old choice; /pl/… and /en/… links keep their language.
  defaultLocale: "en",
  localeDetection: true,
  localeCookie: false,
});

export type Locale = (typeof routing.locales)[number];
