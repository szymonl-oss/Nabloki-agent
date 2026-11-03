// Invoice checks done by code: reading plain text, IBAN checksum, agreed amount, a changed account.
// Pure (no I/O): also runs in the browser for the decision cards and the payments page.
import { moneyIn } from "../outreach/guard";

export type InvoiceReading = {
  amount: number | null;
  currency: string | null;
  /** IBAN without spaces, or another account number (US routing + account, etc.) as written. */
  account: string | null;
  accountKind: "iban" | "other" | null;
  payee: string | null;
  number: string | null;
  source: "model" | "text";
  /** The account this creator was paid to last time, when it differs. */
  previousAccount?: string | null;
};

/** IBAN checksum (ISO 13616, mod 97). */
export function ibanValid(raw: string) {
  const iban = raw.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) return false;
  const moved = iban.slice(4) + iban.slice(0, 4);
  const digits = moved.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55));
  let rest = 0;
  for (const ch of digits) rest = (rest * 10 + Number(ch)) % 97;
  return rest === 1;
}

const IBAN_RE = /\b([A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){2,7}(?:[ ]?[A-Z0-9]{1,4})?)\b/;
const NUMBER_RE = /\b(?:faktur[ay]?|rachun(?:ek|ku)|invoice|rechnung|facture|factura|fattura|nota)\s*(?:vat\s*)?(?:nr\.?|no\.?|number|nummer|n[º°o]\.?|#)?\s*:?\s*([A-Z]{0,4}[\/-]?\d[\w\/-]{1,30})/i;
const TOTAL_RE = /(do zapłaty|razem|suma|total|amount due|balance due|gesamtbetrag|summe|zu zahlen|à payer|importe total|totale)[^\n\d]{0,30}([^\n]{0,40})/i;

/** Code-only reading of invoice text (an email, a text file, the demo). */
export function readInvoiceText(text: string, currency: string): InvoiceReading {
  const ibanMatch = text.toUpperCase().match(IBAN_RE);
  const iban = ibanMatch ? ibanMatch[1].replace(/\s/g, "") : null;
  const other = iban ? null : (text.match(/\b(?:account|konto|acct)\s*(?:no\.?|number|nr)?\s*:?\s*([\d -]{8,34}\d)/i)?.[1]?.trim() ?? null);
  // Prefer the amount next to "total / do zapłaty"; else the largest amount in the text.
  const near = text.match(TOTAL_RE);
  const amounts = near ? moneyIn(near[2], currency) : [];
  const all = amounts.length ? amounts : moneyIn(text, currency);
  const best = [...all].sort((a, b) => b.amount - a.amount)[0];
  return {
    amount: best?.amount ?? null,
    currency: best?.currency ?? null,
    account: iban ?? other,
    accountKind: iban ? "iban" : other ? "other" : null,
    payee: null,
    number: text.match(NUMBER_RE)?.[1] ?? null,
    source: "text",
  };
}


const same = (a: string, b: string) => a.replace(/[\s-]/g, "").toUpperCase() === b.replace(/[\s-]/g, "").toUpperCase();

/** What a person should look at before paying. Pure: also used on the card and the payments page. */
export function invoiceFlags(r: InvoiceReading | null | undefined, agreed: { amount: number; currency: string } | null, pl: boolean): string[] {
  const out: string[] = [];
  if (!r) return out;
  if (r.amount !== null && agreed && (r.amount !== agreed.amount || (r.currency && r.currency !== agreed.currency)))
    out.push(pl ? `Kwota na fakturze (${r.amount} ${r.currency ?? ""}) różni się od uzgodnionej (${agreed.amount} ${agreed.currency}).` : `The invoice amount (${r.amount} ${r.currency ?? ""}) differs from the agreed fee (${agreed.amount} ${agreed.currency}).`);
  if (!r.account) out.push(pl ? "Agent nie znalazł numeru konta: sprawdź fakturę." : "The agent found no bank account: check the invoice.");
  else if (r.accountKind === "iban" && !ibanValid(r.account)) out.push(pl ? "Numer IBAN ma błędną sumę kontrolną: to literówka albo zły numer." : "The IBAN fails its checksum: a typo or a wrong number.");
  if (r.account && r.previousAccount && !same(r.account, r.previousAccount))
    out.push(pl ? `Inny numer konta niż przy poprzedniej wypłacie (${r.previousAccount}). Potwierdź go z twórcą innym kanałem, zanim zapłacisz.` : `A different bank account than last time (${r.previousAccount}). Confirm it with the creator through another channel before paying.`);
  return out;
}

/** Spaces every 4 characters, as banks print an IBAN. */
export const formatAccount = (r: Pick<InvoiceReading, "account" | "accountKind">) => (r.account && r.accountKind === "iban" ? r.account.replace(/(.{4})/g, "$1 ").trim() : (r.account ?? ""));
