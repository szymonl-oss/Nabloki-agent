"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { PLATFORMS } from "@/lib/agent/schemas";
import type { Benchmarks, Spread } from "@/lib/benchmarks";

const select = "h-10 rounded-full border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet";

export function RatesRoom() {
  const t = useTranslations("agency.rates");
  const ta = useTranslations("app");
  const locale = useLocale();
  const [currency, setCurrency] = useState("PLN");
  const [platform, setPlatform] = useState("");
  const [data, setData] = useState<Benchmarks | null>(null);

  useEffect(() => {
    let alive = true;
    fetch(`/api/benchmarks?currency=${currency}${platform ? `&platform=${platform}` : ""}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setData(d.benchmarks))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [currency, platform]);

  const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  const compact = (n: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const range = (s: Spread | null, fmt: (n: number) => string) => (s ? `${fmt(s.low)} – ${fmt(s.high)}` : "—");
  const currencies = [...new Set(["PLN", "EUR", "USD", ...(data?.currencies ?? [])])];

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-2 max-w-3xl text-muted">{t("subtitle")}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <select aria-label={t("currency")} value={currency} onChange={(e) => setCurrency(e.target.value)} className={select}>
          {currencies.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
        <select aria-label={t("platform")} value={platform} onChange={(e) => setPlatform(e.target.value)} className={select}>
          <option value="">{t("allPlatforms")}</option>
          {PLATFORMS.map((p) => (
            <option key={p} value={p}>
              {ta(`platforms.${p}`)}
            </option>
          ))}
        </select>
      </div>

      {!data ? (
        <div className="h-72 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : (
        <>
          <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {(
              [
                [t("stats.collaborations"), String(data.collaborations)],
                [t("stats.withResults"), String(data.withResults)],
                [t("stats.roas"), data.roas ? `${data.roas.median.toLocaleString(locale)}× (${t("n", { n: data.roas.n })})` : "—"],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="card px-4 py-3">
                <dt className="eyebrow text-[10px]">{label}</dt>
                <dd className="display mt-1 text-3xl">{value}</dd>
              </div>
            ))}
          </dl>
          {data.collaborations === 0 ? <p className="card p-5 text-sm text-muted">{t("empty")}</p> : null}

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-line text-subtle">
                <tr>
                  <th scope="col" className="px-4 py-3 font-normal">{t("table.tier")}</th>
                  <th scope="col" className="px-4 py-3 font-normal">{t("table.typical")}</th>
                  <th scope="col" className="px-4 py-3 font-normal">{t("table.range")}</th>
                  <th scope="col" className="px-4 py-3 font-normal">{t("table.asked")}</th>
                  <th scope="col" className="px-4 py-3 text-right font-normal">{t("table.views")}</th>
                  <th scope="col" className="px-4 py-3 text-right font-normal">{t("table.cpm")}</th>
                  <th scope="col" className="px-4 py-3 text-right font-normal">{t("table.roas")}</th>
                </tr>
              </thead>
              <tbody>
                {data.tiers.map((row) => (
                  <tr key={row.tier} className="border-b border-line last:border-0">
                    <th scope="row" className="px-4 py-3 font-medium">{ta(`creator.tiers.${row.tier}`)}</th>
                    <td className="px-4 py-3">
                      {row.typical ? (
                        <span className="flex flex-wrap items-center gap-2">
                          <span className="font-mono">{money(row.typical.amount)}</span>
                          <span className={`rounded-full border px-2 py-0.5 text-[11px] ${row.typical.source === "agency" ? "border-success/40 text-success" : "border-line-strong text-subtle"}`}>
                            {row.typical.source === "agency" ? t("source.agency", { n: row.agreed!.n }) : t("source.market")}
                          </span>
                        </span>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted">
                      {row.typical?.source === "agency" ? range(row.agreed, money) : row.market ? `${money(row.market.low)} – ${money(row.market.high)}` : "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-muted">{row.asked ? `${money(row.asked.median)} (${t("n", { n: row.asked.n })})` : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{row.views ? compact(row.views.median) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{row.cpm ? money(row.cpm.median) : "—"}</td>
                    <td className="px-4 py-3 text-right font-mono">{row.roas ? `${row.roas.median.toLocaleString(locale)}×` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-subtle">{t("note")}</p>
        </>
      )}
    </div>
  );
}
