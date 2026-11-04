// Content rules checked in code before (and regardless of) the model's review.
import type { BrandProfile } from "../agent/schemas";
import type { ContentReviewResult, ProductionSettings } from "./schemas";
import { disclosureFor } from "../markets";
import { rulesIssues, type Rule } from "../rules";

export function defaultProductionSettings(input: { brand: BrandProfile; locale: "pl" | "en"; reward?: string }): ProductionSettings {
  const pl = input.locale === "pl";
  return {
    contractTemplate: pl
      ? `UMOWA O WSPÓŁPRACY REKLAMOWEJ

Strony: {{brand}} („Marka”) oraz {{creator}} („Twórca”), kontakt: {{email}}.

1. Twórca przygotuje i opublikuje: {{deliverables}} w ramach kampanii „{{campaign}}”.
2. Termin przesłania szkicu do akceptacji: {{draftDue}}. Termin publikacji: {{publishDue}}.
3. Wynagrodzenie: {{fee}}, płatne w ciągu 14 dni od publikacji na podstawie rachunku lub faktury. Marka przekaże też produkty: {{products}}.
4. Treść zostanie oznaczona jako reklama zgodnie z prawem i zasadami platformy ({{disclosure}}).
5. Twórca udziela Marce prawa do udostępniania publikacji w kanałach Marki przez 6 miesięcy.
6. Umowa zostaje zawarta w formie dokumentowej z chwilą odpowiedzi Twórcy „AKCEPTUJĘ” na wiadomość z jej treścią.`
      : `ADVERTISING COLLABORATION AGREEMENT

Parties: {{brand}} ("Brand") and {{creator}} ("Creator"), contact: {{email}}.

1. The Creator will produce and publish: {{deliverables}} as part of the "{{campaign}}" campaign.
2. Draft for approval due: {{draftDue}}. Publication due: {{publishDue}}.
3. Fee: {{fee}}, payable within 14 days of publication against an invoice. The Brand will also provide products: {{products}}.
4. The content will be clearly labelled as an advertisement as required by law and platform rules ({{disclosure}}).
5. The Creator grants the Brand the right to share the publication on the Brand's channels for 6 months.
6. This agreement is concluded when the Creator replies "I ACCEPT" to the message containing it.`,
    // A discount code sells products online; a visit, access or event doesn't need one by default.
    discountPercent: !input.reward || input.reward === "product" ? 15 : 0,
    productsText: input.brand.products.slice(0, 3).join(", "),
    shopifyVariantIds: [],
    draftDays: 10,
    publishDays: 21,
    // The ad disclosure creators use in the brand's market language (#ad, #anzeige, #publicidad…).
    disclosureTags: disclosureFor(input.brand.market?.language ?? input.locale),
    mustMention: [],
  };
}

export function fillTemplate(template: string, values: Record<string, string>) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? `{{${key}}}`);
}

const ACCEPT = /(^|\s)(akceptuj[eę]|i accept|accepted|zgoda|akceptuję warunki)(\s|[.,!]|$)/iu;
export const isContractAcceptance = (text: string) => ACCEPT.test(text.split("\n").filter((l) => !l.trim().startsWith(">")).join("\n").slice(0, 300));

export type ContentCheck = { issues: string[]; blocking: boolean };

/** Hard checks: ad disclosure, discount code, required mentions, forbidden claims. */
export function checkContent(input: {
  submission: string;
  settings: ProductionSettings;
  discountCode: string | null;
  avoid: string[];
  locale: "pl" | "en";
  /** Industry rules (lib/rules): required disclaimers and forbidden claims. */
  rules?: Rule[];
  /** What the agent saw or heard in the video itself, so the caption needn't repeat it. */
  seen?: { disclosure?: boolean; code?: boolean };
}): ContentCheck {
  const text = input.submission.toLowerCase();
  const pl = input.locale === "pl";
  const issues: string[] = [];
  // A link alone can't be checked automatically; the model and the person look at it.
  const isLinkOnly = /^\s*https?:\/\/\S+\s*$/.test(input.submission);
  if (isLinkOnly && !input.seen) return { issues: [], blocking: false };

  const tags = input.settings.disclosureTags.map((t) => t.toLowerCase());
  if (tags.length && !input.seen?.disclosure && !tags.some((t) => text.includes(t))) {
    issues.push(pl ? `Brak oznaczenia reklamy (${input.settings.disclosureTags.join(" lub ")}).` : `Missing ad disclosure (${input.settings.disclosureTags.join(" or ")}).`);
  }
  if (input.discountCode && !input.seen?.code && !text.includes(input.discountCode.toLowerCase())) {
    issues.push(pl ? `Brak kodu rabatowego ${input.discountCode}.` : `Missing discount code ${input.discountCode}.`);
  }
  for (const m of input.settings.mustMention) {
    if (m && !text.includes(m.toLowerCase())) issues.push(pl ? `Brak wymaganej wzmianki: „${m}”.` : `Missing required mention: "${m}".`);
  }
  for (const a of input.avoid) {
    const words = a.toLowerCase().split(/\s+/).filter((w) => w.length > 4);
    if (words.length && words.every((w) => text.includes(w))) issues.push(pl ? `Możliwy zakazany temat lub obietnica: „${a}”.` : `Possible off-limits topic or claim: "${a}".`);
  }
  issues.push(...rulesIssues(input.submission, input.rules ?? [], pl));
  return { issues, blocking: issues.length > 0 };
}

/** Code checks win over the model: a draft with blocking issues is never approved. */
export function mergeReview(model: ContentReviewResult, check: ContentCheck, locale: "pl" | "en"): ContentReviewResult {
  if (!check.blocking) return model;
  const issues = [...new Set([...check.issues, ...model.issues])];
  const feedback =
    model.verdict === "changes"
      ? model.feedback
      : locale === "pl"
        ? `Dziękujemy za szkic! Zanim opublikujesz, poprosimy jeszcze o kilka poprawek:\n${issues.map((i) => `• ${i}`).join("\n")}`
        : `Thanks for the draft! Before you publish, a few changes please:\n${issues.map((i) => `• ${i}`).join("\n")}`;
  return { verdict: model.verdict === "escalate" ? "escalate" : "changes", issues, feedback };
}

export function discountCodeFor(creatorName: string) {
  const base = creatorName
    .toUpperCase()
    .replace(/Ł/g, "L")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\(DEMO\)/, "")
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  return `${base || "CREATOR"}${Math.floor(10 + Math.random() * 89)}`;
}
