"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import type { Forecast } from "@/lib/benchmarks/forecast";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Data = { offer: { budget: number; currency: string; showToClient: boolean } | null; budget: number; currency: string; forecast: Forecast };

const field =
  "rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

/** "What does this budget buy?" for the client offer: creators that fit, reach and sales ranges. */
export function OfferCard({ runId }: { runId: string }) {
  const t = useTranslations("agency.offer");
  const ta = useTranslations("app");
  const locale = useLocale();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Data | null>(null);
  const [budget, setBudget] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  // Recompute as the budget changes (debounced), starting from the saved offer.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const id = setTimeout(
      () => {
        fetch(`/api/runs/${runId}/offer${budget ? `?budget=${Number(budget)}` : ""}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : null))
          .then((d: Data | null) => {
            if (!alive || !d) return;
            setData(d);
            if (!budget) {
              setBudget(String(d.budget));
              setShow(Boolean(d.offer?.showToClient));
            }
          })
          .catch(() => {});
      },
      budget ? 350 : 0,
    );
    return () => {
      alive = false;
      clearTimeout(id);
    };
  }, [open, budget, runId]);

  async function save() {
    if (!data) return;
    setSaving(true);
    const res = await fetch(`/api/runs/${runId}/offer`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ budget: Number(budget), currency: data.currency, showToClient: show }) });
    setSaving(false);
    if (!res.ok) return toast(t("error"), "error");
    setData(await res.json());
    toast(t(show ? "savedShown" : "saved"));
  }

  const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: data?.currency ?? "PLN", maximumFractionDigits: 0 }).format(n);
  const compact = (n: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const f = data?.forecast;

  return (
    <section className="card mb-6 flex flex-col gap-4 p-5" aria-labelledby="offer-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="offer-title" className="text-lg font-semibold tracking-tight">
            {t("title")}
          </h2>
          <p className="text-sm text-muted">{t("subtitle")}</p>
        </div>
        <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className={buttonClass("secondary", "h-9 px-4 text-sm")}>
          {open ? t("hide") : t("open")}
        </button>
      </div>

      {open ? (
        !f ? (
          <div className="h-40 animate-pulse rounded-2xl bg-white/[0.03]" />
        ) : (
          <>
            <label className="flex flex-col gap-1.5 text-sm text-muted sm:max-w-xs">
              {t("budget")}
              <div className="relative">
                <input type="number" min={0} step={500} inputMode="numeric" value={budget} onChange={(e) => setBudget(e.target.value)} className={`${field} h-11 w-full pr-14`} />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-subtle">{data!.currency}</span>
              </div>
            </label>

            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {(
                [
                  [t("creators"), t("creatorsValue", { count: f.creators.length, spend: money(f.spend) })],
                  [t("views"), f.views.mid ? `${compact(f.views.low)} – ${compact(f.views.high)}` : "—"],
                  [t("cpm"), f.cpm !== null ? money(f.cpm) : "—"],
                  [t("revenue"), f.revenue ? `${money(f.revenue.low)} – ${money(f.revenue.high)}` : t("noSales")],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="min-w-0 rounded-2xl border border-line bg-bg/40 px-4 py-3">
                  <dt className="eyebrow text-[10px]">{label}</dt>
                  <dd className="mt-1 break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>

            {f.byTier.length ? (
              <p className="flex flex-wrap gap-2 text-sm">
                {f.byTier.map((x) => (
                  <span key={x.tier} className="rounded-full border border-line-strong px-3 py-1">
                    {ta(`creator.tiers.${x.tier}`)} × {x.count} · {money(x.spend)}
                  </span>
                ))}
              </p>
            ) : (
              <p className="text-sm text-muted">{t("nothingFits")}</p>
            )}

            {f.creators.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">{t("list", { count: f.creators.length })}</summary>
                <ul className="mt-2 flex flex-col divide-y divide-line rounded-2xl border border-line">
                  {f.creators.map((c) => (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span className="min-w-0">
                        {c.name} <span className="text-subtle">· {ta(`creator.tiers.${c.tier}`)} · {c.campaignName}</span>
                      </span>
                      <span className="font-mono text-xs">
                        {money(c.cost)} <span className="text-subtle">({t(`costSource.${c.costSource}`)})</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}

            <p className="text-xs text-subtle">
              {t("basis", {
                sources: [...f.basis.sources.map((x) => t(`sources.${x}`)), ...(f.basis.salesFrom ? [t("sources.sales", { n: f.basis.salesFrom })] : [])].join(", "),
              })}
              {f.basis.marketTiers.length ? ` ${t("marketTiers", { tiers: f.basis.marketTiers.map((x) => ta(`creator.tiers.${x}`)).join(", ") })}` : ""}
            </p>

            <div className="flex flex-wrap items-center gap-4 border-t border-line pt-4">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} className="size-4 accent-[var(--violet)]" />
                {t("showToClient")}
              </label>
              <button type="button" disabled={saving || !(Number(budget) > 0)} onClick={save} className={buttonClass("primary", "h-10 px-5 text-sm disabled:opacity-60")}>
                {t("save")}
              </button>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
