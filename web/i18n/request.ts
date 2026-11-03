import { hasLocale } from "next-intl";
import { getRequestConfig } from "next-intl/server";
import { routing } from "./routing";

type Tree = { [key: string]: unknown };
const isTree = (v: unknown): v is Tree => Boolean(v) && typeof v === "object" && !Array.isArray(v);
function merge(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = isTree(v) && isTree(base[k]) ? merge(base[k] as Tree, v) : v;
  return out;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested)
    ? requested
    : routing.defaultLocale;

  const own = (await import(`../messages/${locale}.json`)).default;
  // Polish and English are complete; other languages fill what isn't translated yet from English.
  const messages = locale === "pl" || locale === "en" ? own : merge((await import("../messages/en.json")).default, own);
  return { locale, messages };
});
