// Industries with legal limits on advertising (alcohol, gambling, supplements, medicines,
// finance, crypto, nicotine, CBD, products for children, politics). Pure and kept in code:
// the agent applies them when it looks for creators, writes the brief and checks content;
// some campaigns are refused outright. It's a starting list the brand confirms once, not
// legal advice: the person sees every rule before the campaign starts.
import type { BrandProfile } from "./agent/schemas";

export const RULE_CATEGORIES = ["alcohol", "gambling", "supplements", "otc_drugs", "prescription_drugs", "finance", "crypto", "nicotine", "cbd", "children", "political"] as const;
export type RuleCategory = (typeof RULE_CATEGORIES)[number];

type Text = { pl: string; en: string };
export type Rule = {
  category: RuleCategory;
  label: Text;
  /** Why the campaign can't run in this country (influencer ads for it are banned there). */
  banned: Text | null;
  /** The creator and most of their audience must be at least this old. */
  minAge: number | null;
  /** Text that must appear in every post, in the market's language. */
  disclaimers: string[];
  /** Claims that must never appear (checked in code in drafts and in our own messages). */
  bannedClaims: { re: RegExp; label: Text }[];
  /** What else the person should know or arrange (a licence, an approval, a lawyer). */
  notes: Text[];
  /** The brand's legal team (or a lawyer) should approve the content. */
  needsLegal: boolean;
};

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];

const HEALTH_CLAIMS = { re: /\b(lecz[yąe]\w*|wylecz\w*|uleczy\w*|cures?|cured|heals?|treats?|heilt|heilen|guérit|guérir|cura|curar|geneest)\b/i, label: { pl: "obietnica leczenia choroby", en: "a promise to cure or treat a disease" } };
const SURE_PROFIT = { re: /(gwarantowan\w* (zysk|zwrot)|pewny zysk|bez ryzyka|guaranteed (returns?|profits?|income)|risk[- ]free|can'?t lose|sicherer gewinn)/i, label: { pl: "obietnica pewnego zysku lub braku ryzyka", en: "a promise of sure profit or no risk" } };
const SURE_WIN = { re: /(pewna wygrana|łatwe pieniądze|szybki zarobek|sure win|easy money|guaranteed win|get rich)/i, label: { pl: "obietnica wygranej lub łatwych pieniędzy", en: "a promise of winning or easy money" } };
const PESTER = { re: /(poproś (rodziców|mamę|tatę)|ask your (mum|mom|dad|parents)|kup (to )?teraz|buy (it )?now)/i, label: { pl: "namawianie dzieci do kupna", en: "urging children to buy" } };
const DRINK_MORE = { re: /(upij|pij więcej|drink more|get drunk|lepiej się bawisz z|sukces dzięki|more attractive)/i, label: { pl: "zachęcanie do picia albo obietnica sukcesu", en: "encouraging drinking or promising success" } };

const SUPPLEMENT: Record<string, string> = { pl: "Suplement diety", en: "Food supplement", de: "Nahrungsergänzungsmittel", fr: "Complément alimentaire", es: "Complemento alimenticio", it: "Integratore alimentare", nl: "Voedingssupplement", pt: "Suplemento alimentar" };

function rule(category: RuleCategory, country: string, lang: string): Rule {
  const c = country.toUpperCase();
  const eu = EU.includes(c);
  const base = { category, banned: null, minAge: null, disclaimers: [] as string[], bannedClaims: [] as Rule["bannedClaims"], notes: [] as Text[], needsLegal: false };
  switch (category) {
    case "alcohol": {
      const total = ["NO", "LT", "RU"].includes(c);
      return {
        ...base,
        label: { pl: "Alkohol", en: "Alcohol" },
        banned: total ? { pl: `W tym kraju (${c}) reklama alkoholu jest zakazana.`, en: `Alcohol advertising is banned in this country (${c}).` } : null,
        minAge: c === "US" ? 21 : 18,
        disclaimers: c === "FR" ? ["L'abus d'alcool est dangereux pour la santé, à consommer avec modération."] : [c === "US" ? "21+" : "18+"],
        bannedClaims: [DRINK_MORE],
        notes: [
          ...(c === "PL" ? [{ pl: "W Polsce wolno reklamować tylko piwo, z ostrzeżeniem o szkodliwości alkoholu. Wino i mocne alkohole: reklama zakazana.", en: "In Poland only beer may be advertised, with a health warning. Wine and spirits: advertising banned." }] : []),
          ...(c === "GB" ? [{ pl: "W Wielkiej Brytanii osoby w reklamie alkoholu muszą mieć (i wyglądać na) co najmniej 25 lat.", en: "In the UK people in alcohol ads must be (and look) at least 25." }] : []),
          { pl: "Nie pokazujemy picia przy prowadzeniu auta, sporcie ani w pracy.", en: "No drinking shown with driving, sport or work." },
        ],
        needsLegal: c === "PL" || c === "FR",
      };
    }
    case "gambling": {
      const banned = ["IT", "BE", "NL", "ES"].includes(c);
      return {
        ...base,
        label: { pl: "Zakłady i gry hazardowe", en: "Betting and gambling" },
        banned: banned ? { pl: `W tym kraju (${c}) nie wolno reklamować hazardu z udziałem twórców ani znanych osób.`, en: `Gambling ads with creators or well-known people are banned in this country (${c}).` } : null,
        minAge: c === "US" ? 21 : 18,
        disclaimers: [lang === "pl" ? "18+ Graj odpowiedzialnie" : c === "US" ? "21+ Please gamble responsibly" : "18+ Please gamble responsibly"],
        bannedClaims: [SURE_WIN],
        notes: [{ pl: "Marka musi mieć licencję na tym rynku (w Polsce: zezwolenie Ministra Finansów).", en: "The brand needs a licence in this market." }],
        needsLegal: true,
      };
    }
    case "supplements":
      return {
        ...base,
        label: { pl: "Suplementy diety", en: "Food supplements" },
        disclaimers: [SUPPLEMENT[lang] ?? SUPPLEMENT.en],
        bannedClaims: [HEALTH_CLAIMS],
        notes: [{ pl: "Tylko dozwolone oświadczenia zdrowotne (w UE z listy rozporządzenia 1924/2006). Bez „leczy”, „wyleczy”, „zapobiega chorobie”.", en: "Only permitted health claims (in the EU from the Regulation 1924/2006 list). No \"cures\", \"treats\", \"prevents disease\"." }],
      };
    case "otc_drugs":
      return {
        ...base,
        label: { pl: "Leki bez recepty", en: "Over-the-counter medicines" },
        banned: c === "PL" ? { pl: "W Polsce lek nie może być reklamowany przez osoby znane publicznie, więc współpraca z twórcami jest zakazana.", en: "In Poland a medicine can't be advertised by well-known people, so creator collaborations are banned." } : null,
        bannedClaims: [HEALTH_CLAIMS],
        notes: [{ pl: "Reklama leku ma ścisłe wymogi treści (ulotka, przeciwwskazania).", en: "Medicine ads have strict content rules (leaflet, contraindications)." }],
        needsLegal: true,
      };
    case "prescription_drugs":
      return {
        ...base,
        label: { pl: "Leki na receptę", en: "Prescription medicines" },
        banned: c === "US" || c === "NZ" ? null : { pl: "Leków na receptę nie wolno reklamować publicznie w tym kraju.", en: "Prescription medicines can't be advertised to the public in this country." },
        bannedClaims: [HEALTH_CLAIMS],
        notes: [{ pl: "W USA i Nowej Zelandii wolno, ale z pełną informacją o ryzyku (FDA).", en: "Allowed in the US and New Zealand, with full risk information (FDA)." }],
        needsLegal: true,
      };
    case "finance":
      return {
        ...base,
        label: { pl: "Kredyty, pożyczki i inwestycje", en: "Loans, credit and investments" },
        minAge: 18,
        disclaimers: [lang === "pl" ? "Inwestowanie wiąże się z ryzykiem" : "Capital at risk"],
        bannedClaims: [SURE_PROFIT],
        notes: [
          ...(c === "GB" ? [{ pl: "W Wielkiej Brytanii promocję finansową musi zatwierdzić firma z licencją FCA, zanim twórca ją opublikuje.", en: "In the UK a financial promotion must be approved by an FCA-authorised firm before the creator publishes it." }] : []),
          ...(c === "PL" ? [{ pl: "Przy kredytach i pożyczkach podaj RRSO i przykład reprezentatywny.", en: "For loans include the APR and a representative example." }] : []),
        ],
        needsLegal: true,
      };
    case "crypto":
      return {
        ...base,
        label: { pl: "Kryptowaluty", en: "Crypto" },
        minAge: 18,
        disclaimers: [
          c === "GB"
            ? "Don't invest unless you're prepared to lose all the money you invest. This is a high-risk investment and you should not expect to be protected if something goes wrong."
            : lang === "pl"
              ? "Kryptoaktywa są ryzykowne: możesz stracić wszystkie środki"
              : "Crypto is high-risk: you could lose all the money you invest",
        ],
        bannedClaims: [SURE_PROFIT],
        notes: [{ pl: eu ? "W UE obowiązuje MiCA: tylko dostawcy z zezwoleniem." : "Sprawdź wymogi lokalnego nadzoru finansowego.", en: eu ? "In the EU MiCA applies: only authorised providers." : "Check the local financial regulator's rules." }],
        needsLegal: true,
      };
    case "nicotine":
      return {
        ...base,
        label: { pl: "Papierosy, e-papierosy i nikotyna", en: "Cigarettes, vapes and nicotine" },
        banned: { pl: "Reklama wyrobów tytoniowych i nikotynowych u twórców jest zakazana w UE i wielu krajach, a platformy (Instagram, TikTok, YouTube) zabraniają jej wszędzie.", en: "Tobacco and nicotine ads with creators are banned in the EU and many countries, and the platforms (Instagram, TikTok, YouTube) forbid them everywhere." },
        minAge: 18,
        disclaimers: [],
        bannedClaims: [],
        notes: [],
        needsLegal: true,
      };
    case "cbd":
      return {
        ...base,
        label: { pl: "CBD i konopie", en: "CBD and hemp" },
        minAge: 18,
        bannedClaims: [HEALTH_CLAIMS],
        notes: [{ pl: "Zasady różnią się między krajami, a platformy ograniczają takie reklamy. Bez obietnic zdrowotnych.", en: "Rules differ by country and platforms restrict these ads. No health promises." }],
        needsLegal: true,
      };
    case "children":
      return {
        ...base,
        label: { pl: "Produkty dla dzieci", en: "Products for children" },
        bannedClaims: [PESTER],
        notes: [
          { pl: "Bez bezpośredniego namawiania dzieci do kupna i bez wykorzystywania ich zaufania do twórcy.", en: "No direct appeals to children to buy, and no exploiting their trust in the creator." },
          { pl: "Gdy w materiale występuje dziecko, potrzebna jest zgoda rodzica.", en: "If a child appears in the content, a parent's consent is needed." },
        ],
      };
    case "political":
      return {
        ...base,
        label: { pl: "Polityka i wybory", en: "Politics and elections" },
        banned: { pl: "Nabloki nie prowadzi kampanii politycznych ani wyborczych: obowiązują tu osobne przepisy o finansowaniu i oznaczaniu.", en: "Nabloki doesn't run political or election campaigns: separate rules on funding and labelling apply." },
        notes: [],
      };
  }
}

/** The rules for these categories in this country, written for the market's language. */
export function rulesFor(categories: readonly RuleCategory[], country: string, lang: string): Rule[] {
  return [...new Set(categories)].map((c) => rule(c, country || "US", lang));
}

const KEYWORDS: Record<RuleCategory, RegExp> = {
  alcohol: /\b(piw[ao]|wino|win[ae]\b|wódk\w*|whisk(e)?y|gin|rum|alkohol\w*|alcohol\w*|beer|wine|vodka|brewer(y|ies)|browar\w*|winnic\w*|spirits|likier\w*|cider|cydr|liquor|bier|vin)\b/i,
  gambling: /\b(kasyn\w*|casino\w*|bukmacher\w*|bookmaker\w*|zakład(y|ów) (sportow|bukmacher)\w*|betting|poker|loteri\w*|lotter(y|ies)|gambling|hazard\w*)\b/i,
  supplements: /\b(suplement\w*|supplement\w*|witamin\w*|vitamin\w*|kolagen\w*|collagen|probiotyk\w*|probiotic\w*|odżywk\w*)\b/i,
  otc_drugs: /\b(lek(i|u|ów)?|apte(ka|ki)|pharmac(y|ies)|otc|przeciwbólow\w*|painkillers?|medicines?)\b/i,
  prescription_drugs: /\b(na recept\w*|prescription)\b/i,
  finance: /\b(kredyt\w*|pożycz(ka|ki|ek)|loans?|credit cards?|inwestycj\w*|investments?|investing|brokers?|forex|trading)\b/i,
  crypto: /\b(krypto\w*|crypto\w*|bitcoin|blockchain|nft|altcoin\w*|giełda kryptowalut)\b/i,
  nicotine: /\b(papieros\w*|cigarettes?|e-?papieros\w*|vape\w*|vaping|tyto(ń|niow\w*)|tobacco|nikotyn\w*|nicotine|snus|iqos|e-?cig\w*)\b/i,
  cbd: /\b(cbd|konopi\w*|hemp|cannabis|marihuan\w*|thc)\b/i,
  children: /\b(dla dzieci|dziecięc\w*|niemowl\w*|for kids|children'?s|toys?|zabawk\w*|baby|babies)\b/i,
  political: /\b(partia polityczn\w*|wybor(y|ów|cz\w*)|kandydat\w* na|election\w*|political part(y|ies)|campaign for office)\b/i,
};

/** What the brand's business falls under: the model's reading plus a check in code on its description. */
export function categoriesOf(brand: Pick<BrandProfile, "category" | "products" | "summary"> & { regulated?: RuleCategory[] | null }): RuleCategory[] {
  // Tolerates partial profiles (older campaigns, tests): whatever is there is read.
  const text = [brand.category, ...(brand.products ?? []), brand.summary].filter(Boolean).join(" ");
  const found = RULE_CATEGORIES.filter((c) => KEYWORDS[c].test(text));
  return [...new Set([...(brand.regulated ?? []).filter((c) => (RULE_CATEGORIES as readonly string[]).includes(c)), ...found])];
}

/** Rules broken in a text (a draft, our own message): missing required text, forbidden claims. */
export function rulesIssues(text: string, rules: Rule[], pl: boolean, opts: { disclaimers?: boolean } = {}) {
  const lower = text.toLowerCase();
  const issues: string[] = [];
  for (const r of rules) {
    if (opts.disclaimers !== false)
      for (const d of r.disclaimers) if (!lower.includes(d.toLowerCase())) issues.push(pl ? `Brak obowiązkowego dopisku (${r.label.pl}): „${d}”.` : `Missing required text (${r.label.en}): "${d}".`);
    for (const c of r.bannedClaims) {
      const m = c.re.exec(text);
      if (m) issues.push(pl ? `Niedozwolone (${r.label.pl}): ${c.label.pl} („${m[0]}”).` : `Not allowed (${r.label.en}): ${c.label.en} ("${m[0]}").`);
    }
  }
  return [...new Set(issues)];
}

/** For the agent's prompts: what it must and mustn't write, and whom to look for. */
export function rulesPrompt(rules: Rule[]) {
  if (!rules.length) return "";
  const lines = rules.map((r) => {
    const parts = [
      r.minAge ? `only creators who are ${r.minAge}+ and whose audience is mostly ${r.minAge}+ (no teen-focused creators)` : "",
      r.disclaimers.length ? `every post must include: ${r.disclaimers.map((d) => `"${d}"`).join(", ")}` : "",
      r.bannedClaims.length ? `never: ${r.bannedClaims.map((c) => c.label.en).join("; ")}` : "",
      ...r.notes.map((n) => n.en),
    ].filter(Boolean);
    return `- ${r.label.en}: ${parts.join("; ")}`;
  });
  return `\nLegal rules for this industry (follow them strictly):\n${lines.join("\n")}`;
}

/** Clauses added to the agreement: the creator confirms their age and their audience's. */
export function contractClauses(rules: Rule[], lang: string) {
  const pl = lang === "pl";
  const age = Math.max(0, ...rules.map((r) => r.minAge ?? 0));
  const disclaimers = [...new Set(rules.flatMap((r) => r.disclaimers))];
  const out: string[] = [];
  if (age)
    out.push(
      pl
        ? `Twórca oświadcza, że ma ukończone ${age} lat i że większość jego odbiorców (co najmniej 75%) ma ukończone ${age} lat.`
        : `The Creator confirms they are at least ${age} and that most of their audience (at least 75%) is at least ${age}.`,
    );
  if (disclaimers.length) out.push(pl ? `Każda publikacja zawiera: ${disclaimers.map((d) => `„${d}”`).join(", ")}.` : `Every publication includes: ${disclaimers.map((d) => `"${d}"`).join(", ")}.`);
  const claims = [...new Set(rules.flatMap((r) => r.bannedClaims.map((c) => (pl ? c.label.pl : c.label.en))))];
  if (claims.length) out.push(pl ? `Publikacje nie zawierają: ${claims.join("; ")}.` : `Publications contain no: ${claims.join("; ")}.`);
  return out;
}

type BrandForRules = Pick<BrandProfile, "category" | "products" | "summary" | "market"> & { regulated?: RuleCategory[] | null };

/** The rules for a campaign: the categories the person confirmed (else the detected ones), in the brand's market. */
export function settingsRules(brand: BrandForRules | null | undefined, settings: { rules?: { categories: RuleCategory[] } } | null | undefined, locale = "en") {
  if (!brand) return [];
  return rulesFor(settings?.rules?.categories ?? categoriesOf(brand), brand.market?.country ?? "US", brand.market?.language ?? locale);
}

export const campaignRules = (run: { brand: BrandForRules | null; outreach?: { settings: { rules?: { categories: RuleCategory[] } } } | null; locale: string }) => settingsRules(run.brand, run.outreach?.settings, run.locale);
