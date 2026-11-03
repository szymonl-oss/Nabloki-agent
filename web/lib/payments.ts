// "To pay": every invoice waiting for a transfer, across campaigns and clients, in one list
// with the details to copy into the bank and a CSV export. A person pays in their own bank
// and marks the checked ones as paid in one click (with "Undo"). Nabloki never moves money.
import { payment, type Payment } from "./decisions";
import { applyAction, ActionError, rememberForUndo } from "./outreach/actions";
import { getRun, listRunsByWorkspace } from "./store";
import { listClients } from "./workspace";

export type PaymentRow = Payment & { campaign: string; client: string | null };

export async function listPayments(workspaceId: string): Promise<PaymentRow[]> {
  const [runs, clients] = await Promise.all([listRunsByWorkspace(workspaceId), listClients(workspaceId)]);
  const names = new Map(clients.map((c) => [c.id, c.name]));
  return runs
    .flatMap((run) =>
      (run.outreach?.deals ?? []).flatMap((d) => {
        const p = payment(run, d);
        return p ? [{ ...p, campaign: run.campaigns.find((c) => c.id === d.campaignId)?.name ?? "", client: run.clientId ? (names.get(run.clientId) ?? null) : null }] : [];
      }),
    )
    .sort((a, b) => (a.receivedAt ?? "").localeCompare(b.receivedAt ?? ""));
}

/** A cell that a spreadsheet won't run as a formula. */
const cell = (v: string | number | null) => {
  let s = v === null ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function paymentsCsv(rows: PaymentRow[], pl: boolean) {
  const head = pl ? ["Odbiorca", "Konto", "Kwota", "Waluta", "Tytuł przelewu", "Twórca", "Kampania", "Klient", "Uwagi"] : ["Payee", "Account", "Amount", "Currency", "Reference", "Creator", "Campaign", "Client", "Notes"];
  const lines = rows.map((r) => [r.payee, r.account, r.amount, r.currency, r.reference, r.creator, r.campaign, r.client, r.flags.join(" ")].map(cell).join(","));
  return `﻿${[head.join(","), ...lines].join("\r\n")}\r\n`;
}

/**
 * Marks the checked invoices as paid. Only rows still waiting and with nothing flagged are
 * taken: a flagged invoice (other amount, bad or changed account) is decided on its own card.
 */
export async function markPaid(workspaceId: string, items: { runId: string; dealId: string }[], actor: string) {
  const open = new Map((await listPayments(workspaceId)).map((p) => [`${p.runId}:${p.dealId}`, p]));
  const byRun = new Map<string, string[]>();
  const skipped: string[] = [];
  for (const i of items) {
    const p = open.get(`${i.runId}:${i.dealId}`);
    if (!p || p.flags.length) skipped.push(i.dealId);
    else byRun.set(i.runId, [...(byRun.get(i.runId) ?? []), i.dealId]);
  }
  const done: string[] = [];
  const undo: { runId: string; token: string }[] = [];
  for (const [runId, dealIds] of byRun) {
    const run = await getRun(runId);
    if (!run || run.workspaceId !== workspaceId) continue;
    const token = await rememberForUndo(run, dealIds, actor);
    if (token) undo.push({ runId, token });
    for (const dealId of dealIds) {
      try {
        await applyAction(runId, { action: "mark_paid", dealId }, actor, { batch: "payments" });
        done.push(dealId);
      } catch (err) {
        if (!(err instanceof ActionError)) throw err;
        skipped.push(dealId);
      }
    }
  }
  return { done, skipped, undo };
}
