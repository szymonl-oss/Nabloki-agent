// Kinds of collaboration beyond "a creator publishes a post": content for the brand's own
// ads (UGC), a monthly ambassador, a commission on sales, an event, a giveaway, and
// permission to run ads from the creator's account. Pure: decides the production steps
// and what the agreement, the brief and the content check say.
import type { OutreachSettings } from "./outreach/schemas";
import type { Production } from "./production/schemas";

export const COLLABS = ["post", "ugc", "ambassador", "affiliate", "event", "giveaway"] as const;
export type Collab = (typeof COLLABS)[number];

export const collabOf = (s: Pick<OutreachSettings, "collab">): Collab => s.collab ?? "post";
/** UGC isn't published by the creator: the brand uses it in its own ads. */
export const publishes = (s: Pick<OutreachSettings, "collab">) => collabOf(s) !== "ugc";
/** Live coverage of an event can't be approved in advance. */
export const needsDraft = (s: Pick<OutreachSettings, "collab">) => collabOf(s) !== "event";
export const months = (s: Pick<OutreachSettings, "months">) => Math.max(1, s.months ?? 3);

/** Where an approved draft goes: UGC is delivered (done), everything else waits for publication. */
export function afterApproval(p: Production, s: Pick<OutreachSettings, "collab">) {
  if (publishes(s)) {
    p.stage = "approved";
  } else {
    p.stage = "published";
    p.publishedUrl = null;
    p.delivered = true;
  }
}

/** The agreement's extra terms for this kind of collaboration (always approved by a person with the agreement). */
export function collabClauses(s: Pick<OutreachSettings, "collab" | "ugcMonths" | "months" | "commissionPercent" | "giveawayPrize" | "whitelistDays" | "currency">, lang: string) {
  const pl = lang === "pl";
  const out: string[] = [];
  switch (collabOf(s)) {
    case "ugc": {
      const m = s.ugcMonths ?? 12;
      out.push(
        pl
          ? `Twórca przygotowuje materiał dla Marki i nie publikuje go na swoich kontach. Twórca udziela Marce licencji na wykorzystanie materiału w reklamach i kanałach Marki (media społecznościowe, strona, reklamy płatne) przez ${m} miesięcy, na terytorium wszystkich krajów.`
          : `The Creator makes the content for the Brand and doesn't publish it on their own accounts. The Creator grants the Brand a licence to use the content in the Brand's ads and channels (social media, website, paid ads) for ${m} months, worldwide.`,
      );
      out.push(pl ? "Twórca przekazuje plik w najwyższej jakości (pion 9:16), bez muzyki objętej prawami autorskimi." : "The Creator delivers the file in the best quality (vertical 9:16), without copyrighted music.");
      break;
    }
    case "ambassador": {
      const m = months(s);
      out.push(pl ? `Współpraca trwa ${m} miesiące(-y). Co miesiąc Twórca publikuje uzgodnione materiały; wynagrodzenie jest płatne co miesiąc, po publikacjach z danego miesiąca.` : `The collaboration lasts ${m} months. Each month the Creator publishes the agreed content; the fee is paid monthly, after that month's posts.`);
      out.push(pl ? "Każdy miesiąc ma własny brief i własną akceptację szkicu." : "Each month has its own brief and its own draft approval.");
      break;
    }
    case "affiliate": {
      const pct = s.commissionPercent ?? 10;
      out.push(pl ? `Wynagrodzenie Twórcy to ${pct}% wartości sprzedaży z jego kodu rabatowego i linku, liczonej przez 30 dni od publikacji, wypłacane na podstawie rachunku lub faktury.` : `The Creator's fee is ${pct}% of the sales from their discount code and link over 30 days from publication, paid against an invoice.`);
      break;
    }
    case "event":
      out.push(pl ? "Twórca bierze udział w wydarzeniu i publikuje relację w jego trakcie lub w ciągu 48 godzin. Relacji na żywo nie akceptujemy wcześniej; obowiązują zasady z briefu." : "The Creator attends the event and posts coverage during it or within 48 hours. Live coverage isn't approved in advance; the brief's rules apply.");
      break;
    case "giveaway": {
      const prize = s.giveawayPrize?.trim() || (pl ? "nagroda opisana w briefie" : "the prize described in the brief");
      out.push(
        pl
          ? `Regulamin konkursu: organizatorem jest Marka. Nagroda: ${prize}. Konkurs trwa 7 dni od publikacji. Zwycięzców wybiera Marka według kryteriów z posta; Marka wysyła nagrody i odpowiada za ich wydanie. Konkurs nie jest sponsorowany ani administrowany przez platformę (Instagram, TikTok, YouTube).`
          : `Giveaway rules: the Brand is the organiser. Prize: ${prize}. The giveaway runs for 7 days from publication. The Brand picks the winners by the criteria in the post, sends the prizes and is responsible for them. The giveaway isn't sponsored or run by the platform (Instagram, TikTok, YouTube).`,
      );
      out.push(pl ? "Post konkursowy podaje zasady udziału i link do regulaminu." : "The giveaway post states how to enter and links to the rules.");
      break;
    }
  }
  if (s.whitelistDays)
    out.push(
      pl
        ? `Twórca zgadza się, by Marka przez ${s.whitelistDays} dni od publikacji promowała jego publikację jako reklamę z jego konta (np. reklamy partnerskie na Instagramie, Spark Ads na TikToku). Twórca przekaże kod lub dostęp potrzebny do tej reklamy.`
        : `The Creator agrees the Brand may promote their post as an ad from their account (e.g. Instagram partnership ads, TikTok Spark Ads) for ${s.whitelistDays} days from publication. The Creator will provide the code or access needed for it.`,
    );
  return out;
}

/** For the brief prompt: what's different about this collaboration. */
export function collabPrompt(s: Pick<OutreachSettings, "collab" | "ugcMonths" | "months" | "commissionPercent" | "giveawayPrize" | "whitelistDays">) {
  const lines: string[] = [];
  switch (collabOf(s)) {
    case "ugc":
      lines.push(`This is UGC: content for the brand's own ads. The creator must NOT publish it on their profile; they deliver the video file (vertical 9:16, no copyrighted music). No ad disclosure needed in the file itself. Licence: ${s.ugcMonths ?? 12} months.`);
      break;
    case "ambassador":
      lines.push(`This is a ${months(s)}-month ambassador collaboration; this brief is for the current month.`);
      break;
    case "affiliate":
      lines.push(`The creator earns ${s.commissionPercent ?? 10}% of sales from their code and link: make the code and link prominent.`);
      break;
    case "event":
      lines.push("This is event coverage: the creator posts during the event or within 48 hours; there is no draft approval, so state clearly what must and mustn't be shown.");
      break;
    case "giveaway":
      lines.push(`This is a giveaway (prize: ${s.giveawayPrize || "see the agreement"}): the post must explain how to enter, say it lasts 7 days, link to the rules and say the platform doesn't sponsor it.`);
      break;
  }
  if (s.whitelistDays) lines.push(`After publication we'll run the post as an ad from the creator's account for ${s.whitelistDays} days: ask them to have the partnership-ads code ready.`);
  return lines.length ? `\nThis collaboration: ${lines.join(" ")}` : "";
}

/** Content checks that depend on the kind of collaboration. */
export function collabIssues(text: string, s: Pick<OutreachSettings, "collab">, pl: boolean) {
  if (collabOf(s) === "giveaway" && !/regulamin|rules|terms|bases|règlement|teilnahmebedingungen|regolamento/i.test(text)) return [pl ? "Brak informacji o regulaminie konkursu (zasady udziału i link)." : "No mention of the giveaway rules (how to enter and a link)."];
  return [];
}
