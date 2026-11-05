"use client";

import { DownloadLink } from "@/components/ui/DownloadLink";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { PaymentRow } from "@/lib/payments";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { UndoProvider, useUndo } from "@/components/decisions/Undo";

const keyOf = (p: Pick<PaymentRow, "runId" | "dealId">) => `${p.runId}:${p.dealId}`;

function Copy({ value, label }: { value: string; label: string }) {
  const t = useTranslations("agency.payments");
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() => navigator.clipboard?.writeText(value).then(() => toast(t("copied", { what: label })), () => {})}
      className="rounded-full border border-line px-2 py-0.5 text-xs text-muted hover:border-line-strong hover:text-fg"
      aria-label={`${t("copy")}: ${label}`}
    >
      {t("copy")}
    </button>
  );
}

function Board() {
  const t = useTranslations("agency.payments");
  const locale = useLocale();
  const toast = useToast();
  const offerUndo = useUndo();
  const [rows, setRows] = useState<PaymentRow[] | null>(null);
  // Unchecked by the person; everything without a flag starts checked.
  const [unchecked, setUnchecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/payments", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setRows(((await res.json()) as { payments: PaymentRow[] }).payments);
  }, []);
  useEffect(() => {
    let alive = true;
    fetch("/api/payments", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { payments: PaymentRow[] } | null) => alive && d && setRows(d.payments))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const money = (amount: number | null, currency: string | null) => {
    if (amount === null) return "—";
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: currency ?? "USD" }).format(amount);
    } catch {
      return `${amount} ${currency ?? ""}`;
    }
  };

  const ready = useMemo(() => (rows ?? []).filter((r) => !r.flags.length), [rows]);
  const selected = ready.filter((r) => !unchecked.has(keyOf(r)));
  const sums = new Map<string, number>();
  for (const r of selected) if (r.amount !== null) sums.set(r.currency ?? "", (sums.get(r.currency ?? "") ?? 0) + r.amount);
  const totals = [...sums].map(([c, a]) => money(a, c || null)).join(" + ");

  async function markPaid() {
    if (!selected.length) return;
    setBusy(true);
    const res = await fetch("/api/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: selected.map((r) => ({ runId: r.runId, dealId: r.dealId })) }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast(t("error"), "error");
    const r = (await res.json()) as { done: string[]; skipped: string[]; undo: { runId: string; token: string }[] };
    await load();
    const label = r.skipped.length ? t("partly", { done: r.done.length, skipped: r.skipped.length }) : t("marked", { n: r.done.length });
    const [first, ...more] = r.undo;
    if (first) offerUndo({ ...first, more, label, onUndone: load });
    else toast(label);
  }

  if (!rows) return <div className="h-60 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
          <p className="mt-2 max-w-2xl text-muted">{rows.length ? t("summary", { n: rows.length, flagged: rows.length - ready.length }) : t("empty")}</p>
        </div>
        {rows.length ? (
          <DownloadLink href={`/api/payments?format=csv&locale=${locale}`} fallbackName="payments.csv" className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("csv")}
          </DownloadLink>
        ) : null}
      </header>

      {rows.length ? (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const k = keyOf(r);
            const flagged = r.flags.length > 0;
            const checked = !flagged && !unchecked.has(k);
            return (
              <li key={k} className={`card flex flex-col gap-3 p-4 sm:flex-row sm:items-start ${flagged ? "border-coral/40" : ""}`}>
                <label className="flex shrink-0 items-center gap-3 sm:pt-1">
                  <input
                    type="checkbox"
                    className="size-5 accent-[var(--color-violet,#8b5cf6)]"
                    checked={checked}
                    disabled={flagged}
                    onChange={(e) =>
                      setUnchecked((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.delete(k);
                        else n.add(k);
                        return n;
                      })
                    }
                    aria-label={t("select", { name: r.creator })}
                  />
                  <span className="text-lg font-semibold tabular-nums sm:hidden">{money(r.amount, r.currency)}</span>
                </label>
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium">
                      {r.payee}
                      <span className="ml-2 text-sm font-normal text-subtle">
                        {[r.client, r.campaign].filter(Boolean).join(" · ")}
                      </span>
                    </p>
                    <span className="hidden text-lg font-semibold tabular-nums sm:inline">{money(r.amount, r.currency)}</span>
                  </div>
                  <dl className="grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-[auto_1fr]">
                    <dt className="text-subtle">{t("account")}</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="break-all font-mono">{r.account ?? "—"}</span>
                      {r.account ? <Copy value={r.account.replace(/\s/g, "")} label={t("account")} /> : null}
                    </dd>
                    <dt className="text-subtle">{t("reference")}</dt>
                    <dd className="flex min-w-0 flex-wrap items-center gap-2">
                      <span className="break-words">{r.reference}</span>
                      <Copy value={r.reference} label={t("reference")} />
                    </dd>
                    {r.amount !== null ? (
                      <>
                        <dt className="text-subtle">{t("amount")}</dt>
                        <dd className="flex items-center gap-2">
                          <span className="tabular-nums">{r.amount.toFixed(2)} {r.currency}</span>
                          <Copy value={r.amount.toFixed(2)} label={t("amount")} />
                        </dd>
                      </>
                    ) : null}
                  </dl>
                  {flagged ? (
                    <div className="rounded-xl border border-coral/40 bg-coral/10 px-3 py-2 text-sm text-coral">
                      <p className="font-medium">{t("flagged")}</p>
                      <ul className="mt-1 list-disc pl-5">
                        {r.flags.map((f) => (
                          <li key={f}>{f}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <Link href={`/app/${r.runId}?tab=deals&deal=${r.dealId}`} className="self-start text-sm text-muted underline underline-offset-4 hover:text-fg">
                    {t("open")}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}

      {ready.length ? (
        <div className="sticky bottom-4 z-10 flex flex-col gap-3 rounded-[var(--card-radius)] border border-line-strong bg-surface-2/95 p-4 shadow-[0_12px_40px_-12px_rgb(0_0_0/0.8)] backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-muted">{t("how")}</p>
          <button type="button" onClick={markPaid} disabled={busy || !selected.length} className={buttonClass("primary", "shrink-0")}>
            {t("markPaid", { n: selected.length, total: totals || "—" })}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** "To pay": the week's transfers in one list. Nabloki never moves money; the person pays in their bank. */
export function PaymentsBoard() {
  return (
    <div className="px-4 pt-10 pb-16 sm:px-8">
      <UndoProvider>
        <Board />
      </UndoProvider>
    </div>
  );
}
