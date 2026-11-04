// Reading a creator's invoice so nobody retypes it: amount, bank account, invoice number.
// The model reads a PDF or a photo; plain text (an email, the demo) is read by code. Every
// reading is then checked by code (lib/invoices/check) and a person pays in their own bank.
// Nabloki never moves money.
import { z } from "zod";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { countUsage, modelFor } from "../agent/llm";
import { pricedModel, withProvider } from "../agent/providers";
import { kvGet, kvSet } from "../kv";
import { readInvoiceText, type InvoiceReading } from "./check";

export * from "./check";

const readingSchema = z.object({
  amount: z.number().nullable().describe("Total amount to pay (gross), as a number"),
  currency: z.string().nullable().describe("ISO 4217 code, e.g. EUR"),
  account: z.string().nullable().describe("IBAN, or another bank account number exactly as written"),
  payee: z.string().nullable().describe("Who is paid: the seller's name"),
  number: z.string().nullable().describe("Invoice number"),
});

let modelOverride: ((file: { type: string; data: string }) => Promise<z.infer<typeof readingSchema>>) | null = null;
export function setInvoiceModelForTests(fn: typeof modelOverride) {
  modelOverride = fn;
}

async function readWithModel(file: { type: string; data: string }) {
  if (modelOverride) return modelOverride(file);
  const doc =
    file.type === "application/pdf"
      ? ({ type: "document", source: { type: "base64", media_type: "application/pdf", data: file.data } } as const)
      : ({ type: "image", source: { type: "base64", media_type: file.type as "image/png" | "image/jpeg", data: file.data } } as const);
  let provider = "anthropic" as "anthropic" | "kie";
  const res = await withProvider(["format", "documents"], (client, p) => {
    provider = p;
    return client.beta.messages.parse({
    model: modelFor("read_invoice"),
    max_tokens: 2000,
    system: "You read invoices and bills. Copy values exactly as printed; never guess. If a value is not on the document, return null.",
    output_config: { effort: "low", format: betaZodOutputFormat(readingSchema) },
    messages: [{ role: "user", content: [doc, { type: "text", text: "Read this invoice: total to pay, currency, bank account, seller and invoice number." }] }],
  });
  });
  await countUsage(pricedModel(provider, provider === "kie" ? modelFor("read_invoice") : res.model), res.usage, "read_invoice");
  if (!res.parsed_output) throw new Error("no_result");
  return res.parsed_output;
}

/** Reads the invoice: the model for a PDF or photo (when available), else code on the text. */
export async function readInvoice(input: { text: string; file: { type: string; data: string } | null; currency: string; useModel: boolean }): Promise<InvoiceReading> {
  const fromText = readInvoiceText(input.text, input.currency);
  if (!input.file || !input.useModel) return fromText;
  try {
    const m = await readWithModel(input.file);
    const account = m.account?.replace(/\s/g, "").toUpperCase() ?? null;
    const isIban = Boolean(account && /^[A-Z]{2}\d{2}/.test(account));
    return {
      amount: m.amount ?? fromText.amount,
      currency: m.currency?.toUpperCase() ?? fromText.currency,
      account: isIban ? account : (m.account ?? fromText.account),
      accountKind: isIban ? "iban" : m.account ? "other" : fromText.accountKind,
      payee: m.payee,
      number: m.number ?? fromText.number,
      source: "model",
    };
  } catch (err) {
    console.error("invoice reading failed", err);
    return fromText;
  }
}

/** Who a creator was paid to before (kept per workspace, saved when a person marks an invoice paid). */
const payeeKey = (workspaceId: string, who: string) => `${workspaceId}:${who.toLowerCase()}`;
export const lastPayee = (workspaceId: string, who: string) => kvGet<{ account: string; at: string }>("payees", payeeKey(workspaceId, who));
export const rememberPayee = (workspaceId: string, who: string, account: string) => kvSet("payees", payeeKey(workspaceId, who), { account, at: new Date().toISOString() });

