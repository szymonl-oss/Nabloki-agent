import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createNewRun, fillGaps } from "@/lib/agent/pipeline";
import { decisionsFor } from "@/lib/decisions";
import { approveBatch } from "@/lib/decisions/batch";
import { ibanValid, invoiceFlags, lastPayee, readInvoice, readInvoiceText, setInvoiceModelForTests } from "@/lib/invoices";
import { applyAction, undoDecision } from "@/lib/outreach/actions";
import { defaultSettings } from "@/lib/outreach/policy";
import { startOutreach } from "@/lib/outreach/runner";
import { listPayments, markPaid, paymentsCsv } from "@/lib/payments";
import { resultsInbound } from "@/lib/results/runner";
import { getRun, updateRun } from "@/lib/store";
import { createWorkspace } from "@/lib/workspace";

beforeEach(async () => {
  process.env.NABLOKI_DATA_DIR = await mkdtemp(path.join(tmpdir(), "nabloki-inv-"));
  process.env.NABLOKI_DEMO = "1";
  process.env.NABLOKI_DEMO_DELAY_MS = "0";
});
afterEach(() => setInvoiceModelForTests(null));

describe("reading an invoice by code", () => {
  it("checks IBANs with the mod-97 checksum", () => {
    expect(ibanValid("PL61 1090 1014 0000 0712 1981 2874")).toBe(true);
    expect(ibanValid("DE89370400440532013000")).toBe(true);
    expect(ibanValid("GB82 WEST 1234 5698 7654 32")).toBe(true);
    expect(ibanValid("PL61 1090 1014 0000 0712 1981 2875")).toBe(false);
    expect(ibanValid("12345")).toBe(false);
  });

  it("finds the total, the account and the number in several languages", () => {
    expect(readInvoiceText("Faktura nr FV/2026/11/7\nNetto 1 000 zł\nDo zapłaty: 1 230,00 zł\nKonto: PL61 1090 1014 0000 0712 1981 2874", "PLN")).toMatchObject({
      amount: 1230,
      currency: "PLN",
      account: "PL61109010140000071219812874",
      accountKind: "iban",
      number: "FV/2026/11/7",
      source: "text",
    });
    expect(readInvoiceText("Rechnung Nr. RE-2026-15\nGesamtbetrag: 850,00 €\nIBAN DE89 3704 0044 0532 0130 00", "EUR")).toMatchObject({ amount: 850, currency: "EUR", account: "DE89370400440532013000", number: "RE-2026-15" });
    expect(readInvoiceText("Invoice #INV-0042\nSubtotal $1,000\nAmount due: $1,080.00\nAccount number: 000123456789", "USD")).toMatchObject({ amount: 1080, currency: "USD", account: "000123456789", accountKind: "other", number: "INV-0042" });
  });

  it("flags a different amount, a bad IBAN, a missing account and a changed account", () => {
    const base = { amount: 1000, currency: "PLN", account: "PL61109010140000071219812874", accountKind: "iban" as const, payee: null, number: "1", source: "text" as const };
    const agreed = { amount: 1000, currency: "PLN" };
    expect(invoiceFlags(base, agreed, true)).toEqual([]);
    expect(invoiceFlags({ ...base, amount: 1200 }, agreed, true)[0]).toContain("różni się od uzgodnionej");
    expect(invoiceFlags({ ...base, account: "PL61109010140000071219812875" }, agreed, true)[0]).toContain("sumę kontrolną");
    expect(invoiceFlags({ ...base, account: null, accountKind: null }, agreed, false)[0]).toContain("no bank account");
    expect(invoiceFlags({ ...base, previousAccount: "DE89370400440532013000" }, agreed, false)[0]).toContain("different bank account than last time");
    expect(invoiceFlags({ ...base, previousAccount: "PL61 1090 1014 0000 0712 1981 2874" }, agreed, true)).toEqual([]);
  });

  it("uses the model for a PDF or photo, and falls back to the text when it fails", async () => {
    setInvoiceModelForTests(async () => ({ amount: 990, currency: "eur", account: "DE89 3704 0044 0532 0130 00", payee: "Ola Nowak", number: "7/2026" }));
    const file = { type: "application/pdf", data: Buffer.from("%PDF").toString("base64") };
    expect(await readInvoice({ text: "", file, currency: "EUR", useModel: true })).toMatchObject({ amount: 990, currency: "EUR", account: "DE89370400440532013000", accountKind: "iban", payee: "Ola Nowak", source: "model" });
    setInvoiceModelForTests(async () => {
      throw new Error("down");
    });
    expect(await readInvoice({ text: "Do zapłaty 500 zł", file, currency: "PLN", useModel: true })).toMatchObject({ amount: 500, source: "text" });
  });
});

/** A campaign with `n` published collaborations, each waiting for its invoice. */
async function waitingForInvoices(n: number) {
  const ws = await createWorkspace("Lumi");
  const created = await createNewRun({ url: "https://lumi.pl", brief: "", locale: "pl", workspaceId: ws.id });
  await fillGaps(created.id);
  const run = (await getRun(created.id))!;
  await startOutreach(run.id, run.creators.slice(0, n).map((c) => c.id), { ...defaultSettings({ brand: run.brand!, currency: "PLN", locale: "pl" }), vetoHours: 0 });
  await updateRun(run.id, (r) => {
    for (const [i, d] of r.outreach!.deals.entries()) {
      d.status = "agreed";
      d.email = `creator${i}@example.com`;
      d.agreedRate = { amount: 1000, currency: "PLN" } as never;
      d.production = {
        stage: "published",
        address: "x",
        postingDate: null,
        contract: { text: "", status: "accepted" },
        shipping: { status: "shipped", orderRef: null },
        discount: null,
        brief: null,
        draftDueAt: null,
        publishDueAt: null,
        remindersSent: 0,
        reviews: [],
        publishedUrl: "https://example.com/p",
        task: null,
        results: { publishedAt: new Date().toISOString(), snapshots: [], checkpointsDone: [], statsRequestedAt: null, invoice: { status: "requested", amount: 1000, currency: "PLN" }, rating: null, nextOfferDrafted: false },
      };
    }
  });
  const deals = (await getRun(run.id))!.outreach!.deals;
  return { ws, runId: run.id, deals };
}

const invoice = (amount: string, iban: string) => `W załączniku faktura FV/2026/3. Do zapłaty: ${amount}. Konto: ${iban}.`;

describe("invoices to pay", () => {
  it("the agent reads the invoice; the card and the payments list show what to transfer", async () => {
    const { ws, runId, deals } = await waitingForInvoices(3);
    await resultsInbound(runId, deals[0].id, { kind: "invoice", stats: null }, invoice("1 000 zł", "PL61 1090 1014 0000 0712 1981 2874"));
    await resultsInbound(runId, deals[1].id, { kind: "invoice", stats: null }, invoice("1 400 zł", "PL61 1090 1014 0000 0712 1981 2874"));
    await resultsInbound(runId, deals[2].id, { kind: "invoice", stats: null }, invoice("1 000 zł", "PL61 1090 1014 0000 0712 1981 2875"));

    const run = (await getRun(runId))!;
    expect(run.outreach!.deals[1].production!.results!.invoice).toMatchObject({ status: "received", amount: 1400, reading: { number: "FV/2026/3" } });
    const cards = decisionsFor(run, { locale: "pl" }).filter((d) => d.kind === "invoice");
    expect(cards).toHaveLength(3);
    const ok = cards.find((c) => c.dealId === deals[0].id)!;
    expect(ok.batch).toBe("payments");
    expect(ok.facts.find((f) => f.label === "Konto")!.value).toBe("PL61 1090 1014 0000 0712 1981 2874");
    expect(ok.facts.find((f) => f.label === "Tytuł przelewu")!.value).toContain("Faktura FV/2026/3");
    expect(cards.find((c) => c.dealId === deals[1].id)!).toMatchObject({ batch: null, flags: [expect.stringContaining("różni się")] });
    expect(cards.find((c) => c.dealId === deals[2].id)!.flags[0]).toContain("sumę kontrolną");

    const rows = await listPayments(ws.id);
    expect(rows.map((r) => r.flags.length)).toEqual([0, 1, 1]);
    const csv = paymentsCsv(rows, true);
    expect(csv.split("\r\n")[0]).toBe("﻿Odbiorca,Konto,Kwota,Waluta,Tytuł przelewu,Twórca,Kampania,Klient,Uwagi");
    expect(csv).toContain("PL61 1090 1014 0000 0712 1981 2874,1000,PLN");
    expect(paymentsCsv([{ ...rows[0], payee: "=HYPERLINK(1)" }], true)).toContain("'=HYPERLINK(1)");

    // "Paid" takes only what's clean; flagged invoices wait for their own decision.
    const res = await markPaid(ws.id, rows.map((r) => ({ runId: r.runId, dealId: r.dealId })), "boss@lumi.pl");
    expect(res.done).toEqual([deals[0].id]);
    expect(res.skipped.sort()).toEqual([deals[1].id, deals[2].id].sort());
    const after = (await getRun(runId))!.outreach!;
    expect(after.deals[0].production!.results!.invoice.status).toBe("paid");
    expect(after.events.some((e) => e.kind === "person_action" && e.detail === "mark_paid" && e.batch === "payments")).toBe(true);
    expect((await listPayments(ws.id)).length).toBe(2);
    expect((await lastPayee(ws.id, "creator0@example.com"))?.account).toBe("PL61109010140000071219812874");

    // Undo puts it back on the list.
    await undoDecision(runId, res.undo[0].token, "boss@lumi.pl");
    expect((await listPayments(ws.id)).length).toBe(3);
  });

  it("a different account than last time is flagged before paying", async () => {
    const { ws, runId, deals } = await waitingForInvoices(1);
    await resultsInbound(runId, deals[0].id, { kind: "invoice", stats: null }, invoice("1 000 zł", "PL61 1090 1014 0000 0712 1981 2874"));
    await applyAction(runId, { action: "mark_paid", dealId: deals[0].id }, "boss@lumi.pl");

    // The same creator in the next campaign sends another account.
    const next = await waitingForInvoices(1);
    await updateRun(next.runId, (r) => {
      r.workspaceId = ws.id;
      r.outreach!.deals[0].email = "creator0@example.com";
    });
    await resultsInbound(next.runId, next.deals[0].id, { kind: "invoice", stats: null }, invoice("1 000 zł", "DE89 3704 0044 0532 0130 00"));
    const card = decisionsFor((await getRun(next.runId))!, { locale: "pl" }).find((d) => d.kind === "invoice")!;
    expect(card.flags[0]).toContain("Inny numer konta niż przy poprzedniej wypłacie");
    expect(card.batch).toBeNull();
  });

  it("the inbox pack marks clean invoices paid", async () => {
    const { runId, deals } = await waitingForInvoices(2);
    for (const d of deals) await resultsInbound(runId, d.id, { kind: "invoice", stats: null }, invoice("1 000 zł", "PL61 1090 1014 0000 0712 1981 2874"));
    const keys = decisionsFor((await getRun(runId))!, { locale: "pl" }).filter((d) => d.batch === "payments").map((d) => d.key);
    expect(keys).toHaveLength(2);
    const r = await approveBatch(runId, "payments", keys, "boss@lumi.pl");
    expect(r.done).toHaveLength(2);
    expect((await getRun(runId))!.outreach!.deals.every((d) => d.production!.results!.invoice.status === "paid")).toBe(true);
  });
});
