"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import type { RunReport } from "@/lib/results/schemas";
import { buttonClass } from "@/components/ui/Button";

type Data = { report: RunReport; summary: { text: string; at: string } | null };

const labelStyle = {
  ambassador: "border-success/40 bg-success/10 text-success",
  one_off: "border-line-strong text-fg",
  no_repeat: "border-coral/40 text-coral",
} as const;

export function ResultsRoom({ runId }: { runId: string }) {
  const t = useTranslations("results");
  const tl = useTranslations("outreach.production.results.labels");
  const locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [writing, setWriting] = useState(false);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/runs/${runId}/report`, { cache: "no-store" });
    if (res.ok) setData((await res.json()) as Data);
  }, [runId]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      if (!cancelled) await load();
    };
    tick();
    const id = setInterval(tick, 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [load]);

  async function write() {
    setWriting(true);
    setError(false);
    const res = await fetch(`/api/runs/${runId}/report`, { method: "POST" });
    if (res.ok) setData((await res.json()) as Data);
    else setError(true);
    setWriting(false);
  }

  if (!data) return <div className="mx-auto h-40 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;
  const { report, summary } = data;
  const cur = report.currency;
  const money = (n: number | null) => {
    if (n === null) return "—";
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: cur, maximumFractionDigits: 0 }).format(n);
    } catch {
      return `${Math.round(n)} ${cur}`;
    }
  };
  const compact = (n: number | null) => (n === null ? "—" : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n));
  const ratio = (n: number | null) => (n === null ? "—" : `${n.toLocaleString(locale, { maximumFractionDigits: 1 })}×`);

  // The numbers that matter for what the campaign is measured on.
  const goal = report.goal ?? "sales";
  const tiles: [string, string][] =
    goal === "signups"
      ? [
          [t("totals.cost"), money(report.totals.cost)],
          [t("totals.views"), compact(report.totals.views || null)],
          [t("totals.clicks"), String(report.totals.clicks)],
          [t("totals.conversions"), String(report.totals.conversions)],
          [t("totals.costPerConversion"), money(report.totals.costPerConversion)],
          [t("totals.cpm"), money(report.totals.cpm)],
        ]
      : goal === "reach"
        ? [
            [t("totals.cost"), money(report.totals.cost)],
            [t("totals.views"), compact(report.totals.views || null)],
            [t("totals.cpm"), money(report.totals.cpm)],
            [t("totals.clicks"), String(report.totals.clicks)],
          ]
        : [
            [t("totals.cost"), money(report.totals.cost)],
            [t("totals.views"), compact(report.totals.views || null)],
            [t("totals.orders"), String(report.totals.orders)],
            [t("totals.revenue"), money(report.totals.revenue)],
            [t("totals.cpa"), money(report.totals.cpa)],
            [t("totals.roas"), ratio(report.totals.roas)],
          ];
  type Col = "creator" | "campaign" | "cost" | "views" | "orders" | "revenue" | "cpm" | "cpa" | "roas" | "clicks" | "conversions" | "costPerConversion" | "label";
  const cols: Col[] =
    goal === "signups"
      ? ["creator", "campaign", "cost", "views", "clicks", "conversions", "costPerConversion", "label"]
      : goal === "reach"
        ? ["creator", "campaign", "cost", "views", "cpm", "clicks", "label"]
        : ["creator", "campaign", "cost", "views", "orders", "revenue", "cpm", "cpa", "roas", "label"];

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted">{t("note")}</p>
      </header>

      {report.creators.length === 0 ? (
        <p className="card p-6 text-muted">{t("empty")}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {tiles.map(([label, value]) => (
              <div key={label} className="card px-4 py-3">
                <dt className="eyebrow text-[10px]">{label}</dt>
                <dd className="display mt-1 text-2xl sm:text-3xl">{value}</dd>
              </div>
            ))}
          </dl>

          <section className="card p-5 sm:p-6" aria-labelledby="summary-title">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="summary-title" className="text-lg font-semibold tracking-[-0.01em]">
                {t("summaryTitle")}
              </h2>
              <button type="button" onClick={write} disabled={writing} className={buttonClass(summary ? "secondary" : "primary", "h-10 px-4 text-sm disabled:opacity-60")}>
                {writing ? t("writing") : summary ? t("rewrite") : t("write")}
              </button>
            </div>
            <p className="mt-3 max-w-3xl text-pretty text-[17px] leading-relaxed">{summary?.text ?? <span className="text-muted">{t("summaryEmpty")}</span>}</p>
            {error ? (
              <p role="alert" className="mt-2 text-sm text-coral">
                {t("error")}
              </p>
            ) : null}
          </section>

          <section className="card overflow-hidden" aria-label={t("title")}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left text-sm">
                <thead className="border-b border-line text-subtle">
                  <tr>
                    {cols.map((k) => (
                      <th key={k} scope="col" className={`px-4 py-3 font-normal ${["creator", "campaign", "label"].includes(k) ? "" : "text-right"}`}>
                        {t(`table.${k}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.creators.map((c, i) => (
                    <tr key={`${c.dealId}-${i}`} className="border-b border-line last:border-0">
                      <th scope="row" className="px-4 py-3 font-medium">
                        {c.creatorName}
                      </th>
                      {cols.slice(1).map((k) => {
                        const cell = "px-4 py-3 text-right font-mono";
                        switch (k) {
                          case "campaign":
                            return <td key={k} className="px-4 py-3 text-muted">{c.campaignName}</td>;
                          case "cost":
                          case "revenue":
                          case "cpm":
                          case "cpa":
                          case "costPerConversion":
                            return <td key={k} className={cell}>{money(c[k])}</td>;
                          case "views":
                            return <td key={k} className={cell}>{compact(c.views)}</td>;
                          case "orders":
                          case "clicks":
                          case "conversions":
                            return <td key={k} className={cell}>{c[k] ?? "—"}</td>;
                          case "roas":
                            return <td key={k} className={`${cell} ${c.roas !== null && c.roas >= 1 ? "text-success" : c.roas !== null ? "text-coral" : ""}`}>{ratio(c.roas)}</td>;
                          default:
                            return (
                              <td key={k} className="px-4 py-3">
                                {c.label ? <span className={`whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs ${labelStyle[c.label]}`}>{tl(c.label)}</span> : "—"}
                              </td>
                            );
                        }
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
