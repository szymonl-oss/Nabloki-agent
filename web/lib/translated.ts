// Pure helpers for translations (also used by the decision cards in the browser).
import type { Deal, Message } from "./outreach/schemas";

/** A short fingerprint of a text: a translation belongs to exactly that text. */
export function fingerprint(text: string) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0;
  return `${text.length}:${(h >>> 0).toString(36)}`;
}

/** The person's language differs from the creator's: their messages need a translation. */
export const foreign = (deal: Pick<Deal, "language">, personLocale: string) => Boolean(deal.language) && deal.language.toLowerCase().slice(0, 2) !== personLocale.slice(0, 2);

/** The translation of a message, only while it matches the text (an edit makes it stale). */
export const translationOf = (m: Pick<Message, "body" | "translation">) => (m.translation && m.translation.of === fingerprint(m.body) ? m.translation.text : null);

