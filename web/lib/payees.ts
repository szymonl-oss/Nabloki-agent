// Who the brand pays and what it needs from them, by the brand's country, the creator's
// country and whether the creator is a private person or a company. Pure: the creator fills
// it in their hub, the agreement gets the right terms, and a payment waits until the papers
// are in. A starting list confirmed by the brand's accountant, not tax advice.

export type PayeeForm = "individual" | "company";
export type DocKind = "w9" | "w8ben" | "w8bene" | "vat_id" | "tax_residence" | "pl_tax_data" | "company_id";

export type Payee = {
  form: PayeeForm;
  legalName: string;
  country: string;
  /** Company number / tax id (NIP, EIN…), when the creator gives one. */
  taxId?: string | null;
  vatId?: string | null;
  /** What was handed in: a value (a number) or a file in kv "portalFiles" (`${dealId}:doc:${kind}`). */
  docs: Partial<Record<DocKind, { at: string; value?: string | null; fileName?: string | null }>>;
};

type Text = { pl: string; en: string };
export type RequiredDoc = { kind: DocKind; label: Text; why: Text; file: boolean };

const EU = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
export const inEU = (c: string) => EU.includes(c.toUpperCase());

const DOCS: Record<DocKind, Omit<RequiredDoc, "kind">> = {
  w9: { label: { pl: "Formularz W-9", en: "Form W-9" }, why: { pl: "Amerykańska firma płacąca osobie z USA musi mieć jej W-9.", en: "A US company paying a US person needs their W-9." }, file: true },
  w8ben: { label: { pl: "Formularz W-8BEN", en: "Form W-8BEN" }, why: { pl: "Amerykańska firma płacąca osobie spoza USA potrzebuje W-8BEN (potwierdza rezydencję i stawkę podatku).", en: "A US company paying a person outside the US needs a W-8BEN (confirms residence and tax rate)." }, file: true },
  w8bene: { label: { pl: "Formularz W-8BEN-E", en: "Form W-8BEN-E" }, why: { pl: "Amerykańska firma płacąca firmie spoza USA potrzebuje W-8BEN-E.", en: "A US company paying a company outside the US needs a W-8BEN-E." }, file: true },
  vat_id: { label: { pl: "Numer VAT UE", en: "EU VAT number" }, why: { pl: "Faktura między firmami z różnych krajów UE idzie bez VAT („odwrotne obciążenie”), z numerami VAT obu stron.", en: "An invoice between companies in different EU countries goes without VAT (\"reverse charge\"), with both VAT numbers." }, file: false },
  tax_residence: { label: { pl: "Certyfikat rezydencji podatkowej", en: "Certificate of tax residence" }, why: { pl: "Płacąc osobie lub firmie z zagranicy za licencję, polska firma potrzebuje certyfikatu, żeby zastosować umowę o unikaniu podwójnego opodatkowania.", en: "When a Polish company pays a foreign person or company for a licence, it needs the certificate to apply the double-tax treaty." }, file: true },
  pl_tax_data: { label: { pl: "Dane do PIT (PESEL i adres zamieszkania)", en: "Data for the PIT form (PESEL and home address)" }, why: { pl: "Przy umowie o dzieło z osobą prywatną marka pobiera podatek i wystawia PIT-11.", en: "For a contract for specific work with a private person, the brand withholds tax and issues a PIT-11." }, file: false },
  company_id: { label: { pl: "Numer firmy (NIP, numer rejestrowy)", en: "Company number (tax id)" }, why: { pl: "Na fakturze i w umowie z firmą.", en: "For the invoice and the agreement with a company." }, file: false },
};

/** The papers the brand needs before it pays, for this pair of countries and this form. */
export function requiredDocs(payerCountry: string, payee: Pick<Payee, "form" | "country"> | null | undefined): RequiredDoc[] {
  if (!payee) return [];
  const payer = payerCountry.toUpperCase();
  const c = payee.country.toUpperCase();
  const kinds: DocKind[] = [];
  if (payee.form === "company") kinds.push("company_id");
  if (payer === "US") kinds.push(c === "US" ? "w9" : payee.form === "company" ? "w8bene" : "w8ben");
  if (payee.form === "company" && inEU(payer) && inEU(c) && payer !== c) kinds.push("vat_id");
  if (payer === "PL" && c !== "PL") kinds.push("tax_residence");
  if (payer === "PL" && c === "PL" && payee.form === "individual") kinds.push("pl_tax_data");
  return [...new Set(kinds)].map((kind) => ({ kind, ...DOCS[kind] }));
}

/** What's still missing before a payment. */
export const missingDocs = (payerCountry: string, payee: Payee | null | undefined) => requiredDocs(payerCountry, payee).filter((d) => !payee?.docs[d.kind]);

/** EU VAT number format (country prefix + 2-13 characters); the brand still checks it in VIES. */
export const vatIdLooksValid = (v: string) => /^[A-Z]{2}[0-9A-Z+*.]{2,13}$/.test(v.replace(/[\s-]/g, "").toUpperCase());

/** The agreement's terms about who is paid and how, once the creator said who they are. */
export function payeeClauses(payerCountry: string, payee: Payee | null | undefined, lang: string): string[] {
  const pl = lang === "pl";
  if (!payee)
    return [pl ? "Twórca poda dane do rozliczenia (osoba prywatna albo firma) w panelu współpracy; od nich zależy forma rachunku lub faktury." : "The Creator gives their billing details (private person or company) in the collaboration hub; the form of the invoice depends on them."];
  const payer = payerCountry.toUpperCase();
  const c = payee.country.toUpperCase();
  const out: string[] = [];
  if (payee.form === "company") {
    out.push(pl ? `Twórca działa jako firma (${payee.legalName}${payee.taxId ? `, ${payee.taxId}` : ""}) i wystawia fakturę.` : `The Creator acts as a company (${payee.legalName}${payee.taxId ? `, ${payee.taxId}` : ""}) and issues an invoice.`);
    if (inEU(payer) && inEU(c) && payer !== c) out.push(pl ? "Faktura bez VAT z adnotacją „odwrotne obciążenie” (reverse charge) i numerami VAT UE obu stron." : "The invoice is without VAT, marked \"reverse charge\", with both parties' EU VAT numbers.");
  } else if (payer === "PL" && c === "PL") {
    out.push(pl ? `Umowa o dzieło z osobą fizyczną (${payee.legalName}) z przeniesieniem autorskich praw majątkowych w zakresie opisanym wyżej. Marka jako płatnik pobiera zaliczkę na podatek i wystawia PIT-11.` : `A contract for specific work with a private person (${payee.legalName}), transferring the economic copyright as described above. The Brand withholds the tax advance and issues a PIT-11.`);
  } else {
    out.push(pl ? `Twórca jest osobą prywatną (${payee.legalName}) i wystawia rachunek. Podatek od wynagrodzenia rozlicza zgodnie z prawem swojego kraju (${c}).` : `The Creator is a private person (${payee.legalName}) and issues a bill. They settle tax on the fee under the law of their country (${c}).`);
  }
  const docs = requiredDocs(payer, payee).filter((d) => d.kind !== "company_id");
  if (docs.length) out.push(pl ? `Przed wypłatą Twórca przekaże: ${docs.map((d) => d.label.pl).join(", ")}.` : `Before payment the Creator provides: ${docs.map((d) => d.label.en).join(", ")}.`);
  return out;
}
