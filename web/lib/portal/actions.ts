// What a creator can do in their portal. Each step is checked against where the
// collaboration is, recorded in the conversation for the agency, and then handled
// by the same producer logic as an email, minus the guessing.
import { vatIdLooksValid } from "../payees";
import { z } from "zod";
import { freeSlots, slotLabel } from "../rewards";
import { kvGet, kvSet } from "../kv";
import { newMessage, now, withDeal } from "../outreach/state";
import type { Deal } from "../outreach/schemas";
import { applyProductionReply, productionInbound } from "../production/runner";
import type { ProductionReply } from "../production/schemas";
import { getRun } from "../store";
import type { PortalRecord } from "./index";

const MAX_FILE_BYTES = 4 * 1024 * 1024;
const FILE_TYPES = ["application/pdf", "image/png", "image/jpeg"] as const;

export const portalActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("details"), address: z.string().trim().min(5).max(500), postingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().default(null) }),
  z.object({ type: z.literal("book"), slot: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/) }),
  z.object({ type: z.literal("accept_contract"), confirm: z.literal(true) }),
  z.object({ type: z.literal("draft"), text: z.string().trim().min(3).max(5000) }),
  z.object({ type: z.literal("published"), url: z.string().trim().url().max(500).refine((u) => /^https?:\/\//.test(u), "http(s) only") }),
  z
    .object({ type: z.literal("stats"), views: z.number().int().min(0).nullable().default(null), likes: z.number().int().min(0).nullable().default(null), comments: z.number().int().min(0).nullable().default(null) })
    .refine((s) => s.views !== null || s.likes !== null || s.comments !== null, "at least one number"),
  z.object({
    type: z.literal("invoice"),
    note: z.string().trim().max(500).nullable().default(null),
    file: z.object({ name: z.string().trim().min(1).max(120), type: z.enum(FILE_TYPES), data: z.string().max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4) }).nullable().default(null),
  }),
  z.object({ type: z.literal("message"), text: z.string().trim().min(1).max(3000) }),
  z.object({
    type: z.literal("payee"),
    form: z.enum(["individual", "company"]),
    legalName: z.string().trim().min(2).max(200),
    country: z.string().trim().toUpperCase().regex(/^[A-Z]{2}$/),
    taxId: z.string().trim().max(40).nullable().default(null),
    vatId: z.string().trim().max(20).nullable().default(null),
  }),
  z.object({
    type: z.literal("payee_doc"),
    kind: z.enum(["w9", "w8ben", "w8bene", "vat_id", "tax_residence", "pl_tax_data", "company_id"]),
    value: z.string().trim().max(300).nullable().default(null),
    file: z.object({ name: z.string().trim().min(1).max(120), type: z.enum(FILE_TYPES), data: z.string().max(Math.ceil((MAX_FILE_BYTES * 4) / 3) + 4) }).nullable().default(null),
  }),
]);
export type PortalAction = z.infer<typeof portalActionSchema>;

export class PortalError extends Error {}

const reply = (patch: Partial<ProductionReply> & Pick<ProductionReply, "kind">): ProductionReply => ({
  address: null,
  postingDate: null,
  visitSlot: null,
  submission: null,
  publishedUrl: null,
  stats: null,
  reply: null,
  ...patch,
});

/** Whether this step is open right now; a closed step answers 409 instead of silently doing nothing. */
function check(deal: Deal, a: PortalAction) {
  const p = deal.production;
  if (["declined", "opted_out", "stopped", "no_response"].includes(deal.status)) return "closed";
  if (!p) return "not_started";
  switch (a.type) {
    case "details":
      return p.shipping.status === "waiting_address" ? null : "address_locked";
    case "book":
      return p.contract ? "booking_locked" : null;
    case "accept_contract":
      return p.contract?.status === "sent" ? null : "no_contract";
    case "draft": {
      const briefSent = deal.messages.some((m) => m.kind === "brief" && m.status === "sent");
      const last = p.reviews.at(-1);
      // A new draft only after the brief, and after our answer to the previous one.
      const answered = !last || deal.messages.some((m) => m.kind === "feedback" && m.status === "sent" && m.createdAt >= last.at);
      return p.stage === "content" && briefSent && answered && p.clientReview?.status !== "pending" ? null : "not_now";
    }
    case "published":
      return p.stage === "approved" ? null : "not_now";
    case "stats":
      return p.results ? null : "not_now";
    case "invoice":
      return p.results?.invoice.status === "requested" ? null : "not_now";
    case "message":
    case "payee":
      return null;
    case "payee_doc":
      return deal.payee ? null : "not_now";
  }
}

function summary(a: PortalAction, pl: boolean) {
  switch (a.type) {
    case "details":
      return `${pl ? "Adres do wysyłki" : "Shipping address"}:\n${a.address}${a.postingDate ? `\n${pl ? "Preferowana data publikacji" : "Preferred posting date"}: ${a.postingDate}` : ""}`;
    case "book":
      return `${pl ? "Wybrany termin wizyty" : "Chosen visit time"}: ${slotLabel(a.slot, pl ? "pl" : "en")} (${a.slot})`;
    case "accept_contract":
      return pl ? "Akceptuję umowę." : "I accept the agreement.";
    case "draft":
      return `${pl ? "Szkic do akceptacji" : "Draft for review"}:\n${a.text}`;
    case "published":
      return `${pl ? "Opublikowane" : "Published"}: ${a.url}`;
    case "stats":
      return `${pl ? "Statystyki" : "Stats"}: ${[a.views !== null ? `${pl ? "wyświetlenia" : "views"} ${a.views}` : "", a.likes !== null ? `${pl ? "polubienia" : "likes"} ${a.likes}` : "", a.comments !== null ? `${pl ? "komentarze" : "comments"} ${a.comments}` : ""].filter(Boolean).join(", ")}`;
    case "invoice":
      return [pl ? "Faktura przesłana." : "Invoice sent.", a.file ? `${pl ? "Plik" : "File"}: ${a.file.name}` : "", a.note ?? ""].filter(Boolean).join("\n");
    case "message":
      return a.text;
    case "payee":
      return `${pl ? "Dane do rozliczenia" : "Billing details"}: ${a.legalName} (${a.form === "company" ? (pl ? "firma" : "company") : pl ? "osoba prywatna" : "private person"}, ${a.country})${a.taxId ? `, ${a.taxId}` : ""}${a.vatId ? `, VAT ${a.vatId}` : ""}`;
    case "payee_doc":
      return `${pl ? "Dokument do rozliczenia" : "Billing document"}: ${a.kind}${a.file ? ` (${a.file.name})` : ""}`;
  }
}

export const invoiceFile = (dealId: string) => kvGet<{ name: string; type: string; data: string; at: string }>("portalFiles", `${dealId}:invoice`);

export async function portalAction(record: PortalRecord, a: PortalAction) {
  const run = await getRun(record.runId);
  const deal = run?.outreach?.deals.find((d) => d.id === record.dealId);
  if (!run || !deal) throw new PortalError("not_found");
  const blocked = check(deal, a);
  if (blocked) throw new PortalError(blocked);
  // Only a time we offered and nobody else took.
  if (a.type === "book" && !freeSlots(run.outreach!.settings, run.outreach!.deals, deal.id).includes(a.slot)) throw new PortalError("slot_taken");

  // Billing details and tax papers: kept on the collaboration; files never leave the agency's storage.
  if (a.type === "payee" || a.type === "payee_doc") {
    if (a.type === "payee_doc" && a.kind === "vat_id" && a.value && !vatIdLooksValid(a.value)) throw new PortalError("invalid_vat");
    if (a.type === "payee_doc" && !a.value && !a.file) throw new PortalError("invalid_input");
    if (a.type === "payee_doc" && a.file) {
      const size = Buffer.from(a.file.data, "base64").length;
      if (!size || size > MAX_FILE_BYTES) throw new PortalError("file_too_large");
      await kvSet("portalFiles", `${deal.id}:doc:${a.kind}`, { name: a.file.name, type: a.file.type, data: a.file.data, at: now().toISOString() });
    }
    const text = summary(a, deal.language === "pl");
    await withDeal(run.id, deal.id, (d) => {
      const at = now().toISOString();
      if (a.type === "payee") d.payee = { form: a.form, legalName: a.legalName, country: a.country, taxId: a.taxId, vatId: a.vatId, docs: { ...(d.payee?.docs ?? {}), ...(a.taxId && a.form === "company" ? { company_id: { at, value: a.taxId } } : {}), ...(a.vatId ? { vat_id: { at, value: a.vatId } } : {}) } };
      else if (d.payee) d.payee.docs[a.kind] = { at, value: a.value, fileName: a.file?.name ?? null };
      d.messages.push(newMessage({ direction: "in", kind: "portal", subject: "", body: text, status: "received", sendAt: null, sentAt: at }));
    });
    return (await getRun(run.id))!;
  }

  let file: { name: string; type: string; size: number; at: string } | null = null;
  if (a.type === "invoice" && a.file) {
    const size = Buffer.from(a.file.data, "base64").length;
    if (!size || size > MAX_FILE_BYTES) throw new PortalError("file_too_large");
    const at = now().toISOString();
    await kvSet("portalFiles", `${deal.id}:invoice`, { name: a.file.name, type: a.file.type, data: a.file.data, at });
    file = { name: a.file.name, type: a.file.type, size, at };
  }

  // What the creator did shows up in the conversation like an email would.
  const text = summary(a, deal.language === "pl");
  await withDeal(run.id, deal.id, (d) => {
    d.messages.push(newMessage({ direction: "in", kind: "portal", subject: "", body: text, status: "received", sendAt: null, sentAt: now().toISOString() }));
  });

  switch (a.type) {
    case "details":
      await applyProductionReply(run.id, deal.id, reply({ kind: "details", address: a.address, postingDate: a.postingDate }), text);
      break;
    case "book":
      await applyProductionReply(run.id, deal.id, reply({ kind: "details", visitSlot: a.slot }), text);
      break;
    case "accept_contract":
      await applyProductionReply(run.id, deal.id, reply({ kind: "contract_accepted" }), text);
      break;
    case "draft":
      await applyProductionReply(run.id, deal.id, reply({ kind: "draft_submission", submission: a.text }), text);
      break;
    case "published":
      await applyProductionReply(run.id, deal.id, reply({ kind: "published", publishedUrl: a.url }), text);
      break;
    case "stats":
      await applyProductionReply(run.id, deal.id, reply({ kind: "stats", stats: { views: a.views?.toString() ?? null, likes: a.likes?.toString() ?? null, comments: a.comments?.toString() ?? null } }), text);
      break;
    case "invoice":
      await applyProductionReply(run.id, deal.id, reply({ kind: "invoice" }), text);
      if (file) await withDeal(run.id, deal.id, (d) => d.production?.results && (d.production.results.invoice.file = file));
      break;
    case "message":
      // A free-form message is read like an email (questions get answered, the rest goes to a person).
      await productionInbound(run.id, deal.id, a.text);
      break;
  }
  return (await getRun(run.id))!;
}
