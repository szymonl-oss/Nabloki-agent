"use client";

import NextLink from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { ShareView } from "@/lib/share/view";

function Section({ title, accent, children }: { title: string; accent: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="flex break-after-avoid items-center gap-3 text-[13px] font-semibold uppercase tracking-[0.12em]" style={{ color: accent }}>
        <span className="h-px w-6" style={{ background: accent }} />
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** A4 document for the agency's client: the plan, creators, feedback and results. Prints as PDF. */
export function PrintReport({ view }: { view: ShareView }) {
  const t = useTranslations("report");
  const ta = useTranslations("app");
  const locale = useLocale();
  const accent = view.agency.brandColor;
  const money = (n: number, currency: string) => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
    } catch {
      return `${Math.round(n)} ${currency}`;
    }
  };
  const compact = (n: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const date = new Date(view.generatedAt).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" });
  const feedback = view.campaigns.flatMap((c) => [
    ...(c.clientFeedback ? [{ name: c.name, f: c.clientFeedback }] : []),
    ...c.creators.filter((x) => x.clientFeedback).map((x) => ({ name: x.name, f: x.clientFeedback! })),
  ]);
  const mark = (v: string | null) => (v === "up" ? "👍" : v === "down" ? "👎" : "💬");

  return (
    <article
      style={{ "--accent": accent } as CSSProperties}
      className="report mx-auto w-full max-w-[210mm] bg-white px-[14mm] py-[16mm] text-[13px] leading-relaxed text-zinc-800 shadow-[0_30px_80px_-30px_rgb(0_0_0/0.6)] print:max-w-none print:p-0 print:shadow-none"
    >
      {/* Cover */}
      <header className="break-after-page pb-6">
        <div className="flex items-center justify-between gap-4">
          {view.agency.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- the agency's own logo, any host
            <img src={view.agency.logoUrl} alt={view.agency.name} className="h-10 max-w-[200px] object-contain" referrerPolicy="no-referrer" />
          ) : (
            <p className="text-lg font-semibold tracking-[-0.01em] text-zinc-900">{view.agency.name}</p>
          )}
          <p className="text-xs text-zinc-500">{date}</p>
        </div>
        <div className="mt-[38mm] h-1.5 w-24 rounded-full" style={{ background: accent }} />
        <p className="mt-6 text-sm font-medium uppercase tracking-[0.14em] text-zinc-500">{t("kicker")}</p>
        <h1 className="mt-3 font-[family-name:var(--font-inter-tight)] text-[44px] font-semibold leading-[1.08] tracking-[-0.02em] text-zinc-950">
          {view.brand?.name ?? view.agency.name}
        </h1>
        {view.brand ? <p className="mt-5 max-w-[150mm] text-[15px] text-zinc-600">{view.brand.summary}</p> : null}
        <dl className="mt-10 grid max-w-[150mm] grid-cols-3 gap-4 border-t border-zinc-200 pt-5 text-xs">
          <div>
            <dt className="text-zinc-500">{t("stats.campaigns")}</dt>
            <dd className="mt-1 text-2xl font-semibold text-zinc-900">{view.campaigns.length}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">{t("stats.creators")}</dt>
            <dd className="mt-1 text-2xl font-semibold text-zinc-900">{view.campaigns.reduce((a, c) => a + c.creators.length, 0)}</dd>
          </div>
          <div>
            <dt className="text-zinc-500">{t("stats.published")}</dt>
            <dd className="mt-1 text-2xl font-semibold text-zinc-900">{view.results?.totals.published ?? "—"}</dd>
          </div>
        </dl>
        <p className="mt-[30mm] text-xs text-zinc-500">{t("preparedBy", { agency: view.agency.name })}</p>
      </header>

      {view.brand ? (
        <Section title={t("brand")} accent={accent}>
          <p className="text-zinc-700">
            <span className="font-medium text-zinc-900">{t("audience")}: </span>
            {view.brand.audience}
          </p>
          <p className="mt-1 text-zinc-500">{view.brand.url.replace(/^https?:\/\//, "")}</p>
        </Section>
      ) : null}

      <Section title={t("campaigns")} accent={accent}>
        <div className="flex flex-col gap-8">
          {view.campaigns.map((c, i) => (
            <div key={c.id}>
              <div className="break-inside-avoid">
                <p className="text-xs font-medium uppercase tracking-[0.1em] text-zinc-500">
                  {String(i + 1).padStart(2, "0")} · {ta(`campaigns.labels.${c.label}`)} · {c.platforms.map((p) => ta(`platforms.${p}`)).join(", ")}
                </p>
                <h3 className="mt-1.5 text-xl font-semibold tracking-[-0.01em] text-zinc-950">{c.name}</h3>
                <dl className="mt-3 grid grid-cols-2 gap-x-8 gap-y-3">
                  <div>
                    <dt className="font-medium text-zinc-900">{ta("campaigns.insight")}</dt>
                    <dd className="text-zinc-700">{c.insight}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-zinc-900">{ta("campaigns.mechanic")}</dt>
                    <dd className="text-zinc-700">{c.mechanic}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-zinc-900">{ta("campaigns.formats")}</dt>
                    <dd className="text-zinc-700">{c.formats.join(" · ")}</dd>
                  </div>
                  <div>
                    <dt className="font-medium text-zinc-900">{ta("campaigns.timeline")}</dt>
                    <dd className="text-zinc-700">{c.timeline}</dd>
                  </div>
                  {c.kpis.length ? (
                    <div>
                      <dt className="font-medium text-zinc-900">{ta("campaigns.kpis")}</dt>
                      <dd className="text-zinc-700">{c.kpis.join(" · ")}</dd>
                    </div>
                  ) : null}
                  {c.budget ? (
                    <div>
                      <dt className="font-medium text-zinc-900">{t("budget")}</dt>
                      <dd className="text-zinc-700">
                        {money(c.budget.small, c.budget.currency)} / {money(c.budget.medium, c.budget.currency)} / {money(c.budget.large, c.budget.currency)}
                      </dd>
                    </div>
                  ) : null}
                </dl>
              </div>
              {c.creators.length ? (
                <table className="mt-4 w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="border-b-2 text-zinc-500" style={{ borderColor: accent }}>
                      <th className="py-1.5 pr-3 font-medium">{t("table.creator")}</th>
                      <th className="py-1.5 pr-3 font-medium">{t("table.reach")}</th>
                      <th className="py-1.5 pr-3 font-medium">{t("table.why")}</th>
                      {view.showPrices ? <th className="py-1.5 text-right font-medium">{t("table.rate")}</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {c.creators.map((x) => (
                      <tr key={x.id} className="break-inside-avoid border-b border-zinc-200 align-top">
                        <td className="py-2 pr-3">
                          <span className="font-medium text-zinc-900">{x.name}</span>
                          <span className="block text-zinc-500">
                            {ta(`creator.tiers.${x.tier}`)} · {x.niche}
                          </span>
                        </td>
                        <td className="py-2 pr-3 whitespace-nowrap text-zinc-700">
                          {x.profiles.map((p) => (
                            <span key={p.url} className="block">
                              {ta(`platforms.${p.platform}`)}
                              {p.followers ? ` · ${compact(p.followers)}` : ""}
                            </span>
                          ))}
                        </td>
                        <td className="py-2 pr-3 text-zinc-700">{x.whyFit}</td>
                        {view.showPrices ? (
                          <td className="py-2 text-right whitespace-nowrap text-zinc-700">{x.rate ? `${money(x.rate.min, x.rate.currency)} – ${money(x.rate.max, x.rate.currency)}` : "—"}</td>
                        ) : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : null}
            </div>
          ))}
        </div>
      </Section>

      {feedback.length ? (
        <Section title={t("feedback")} accent={accent}>
          <ul className="flex flex-col gap-1.5">
            {feedback.map(({ name, f }) => (
              <li key={name} className="flex gap-2 text-zinc-700">
                <span>{mark(f.vote)}</span>
                <span>
                  <span className="font-medium text-zinc-900">{name}</span>
                  {f.comment ? ` · ${f.comment}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {view.results && view.results.creators.length ? (
        <Section title={t("results")} accent={accent}>
          <div className="grid grid-cols-4 gap-3">
            {(
              [
                [t("totals.published"), String(view.results.totals.published)],
                [t("totals.views"), compact(view.results.totals.views)],
                [t("totals.orders"), String(view.results.totals.orders)],
                [t("totals.revenue"), money(view.results.totals.revenue, view.results.currency)],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="rounded-xl border border-zinc-200 px-3 py-2.5">
                <p className="text-[11px] text-zinc-500">{label}</p>
                <p className="mt-0.5 text-xl font-semibold text-zinc-900">{value}</p>
              </div>
            ))}
          </div>
          {view.summary ? <p className="mt-4 rounded-xl bg-zinc-50 px-4 py-3 text-zinc-700">{view.summary}</p> : null}
          <table className="mt-4 w-full border-collapse text-left text-[12px]">
            <thead>
              <tr className="border-b-2 text-zinc-500" style={{ borderColor: accent }}>
                <th className="py-1.5 pr-3 font-medium">{t("table.creator")}</th>
                <th className="py-1.5 pr-3 font-medium">{t("table.campaign")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("totals.views")}</th>
                <th className="py-1.5 pr-3 text-right font-medium">{t("totals.orders")}</th>
                <th className="py-1.5 text-right font-medium">{t("totals.revenue")}</th>
              </tr>
            </thead>
            <tbody>
              {view.results.creators.map((r) => (
                <tr key={`${r.creatorName}-${r.campaignName}`} className="break-inside-avoid border-b border-zinc-200">
                  <td className="py-2 pr-3 font-medium text-zinc-900">{r.creatorName}</td>
                  <td className="py-2 pr-3 text-zinc-700">{r.campaignName}</td>
                  <td className="py-2 pr-3 text-right text-zinc-700">{r.views === null ? "—" : compact(r.views)}</td>
                  <td className="py-2 pr-3 text-right text-zinc-700">{r.orders ?? "—"}</td>
                  <td className="py-2 text-right text-zinc-700">{r.revenue === null ? "—" : money(r.revenue, view.results!.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      ) : null}

      <footer className="mt-12 border-t border-zinc-200 pt-4 text-[11px] text-zinc-500">{t("footer", { agency: view.agency.name, date })}</footer>
    </article>
  );
}

/** Loads the report data and shows a toolbar (hidden when printing) above the document. */
export function ReportScreen({ endpoint, back, allowPrices }: { endpoint: string; back: { href: string; label: string }; allowPrices: boolean }) {
  const t = useTranslations("report");
  const [prices, setPrices] = useState(false);
  const [view, setView] = useState<ShareView | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const te = useTranslations("errors");

  const load = useCallback(async () => {
    const res = await fetch(allowPrices ? `${endpoint}?prices=${prices ? 1 : 0}` : endpoint, { cache: "no-store" }).catch(() => null);
    // Unreachable: say so with a retry, instead of an endless skeleton.
    if (!res || res.status >= 500) return setFailed(true);
    setFailed(false);
    if (!res.ok) return setMissing(true);
    setView((await res.json()) as ShareView);
  }, [endpoint, allowPrices, prices]);

  useEffect(() => {
    let alive = true;
    const first = () => alive && load();
    first();
    return () => {
      alive = false;
    };
  }, [load]);

  useEffect(() => {
    if (view?.brand) document.title = `${t("kicker")} · ${view.brand.name}`;
  }, [view, t]);

  return (
    <div className="min-h-dvh px-4 py-6 print:p-0">
      <div className="mx-auto mb-6 flex max-w-[210mm] flex-wrap items-center justify-between gap-3 print:hidden">
        <NextLink href={back.href} className="text-sm text-muted hover:text-fg">
          ← {back.label}
        </NextLink>
        <div className="flex flex-wrap items-center gap-3">
          {allowPrices ? (
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" className="size-4 accent-[var(--violet)]" checked={prices} onChange={(e) => setPrices(e.target.checked)} />
              {t("withPrices")}
            </label>
          ) : null}
          <button type="button" onClick={() => window.print()} disabled={!view} className="inline-flex h-10 items-center rounded-full bg-fg px-5 text-sm font-medium text-bg disabled:opacity-50">
            {t("download")}
          </button>
        </div>
        <p className="w-full text-xs text-subtle">{t("hint")}</p>
      </div>
      {failed && !view ? (
        <div className="flex flex-col items-center gap-4 py-24 text-center text-muted">
          <p>{te("loadFailed")}</p>
          <button type="button" onClick={() => load()} className="rounded-full border border-line-strong px-5 py-2.5 text-sm text-fg hover:bg-white/5">
            {te("retry")}
          </button>
        </div>
      ) : missing ? <p className="py-24 text-center text-muted">{t("missing")}</p> : view ? <PrintReport view={view} /> : <div className="mx-auto h-[60vh] max-w-[210mm] animate-pulse rounded-lg bg-white/[0.05]" />}
    </div>
  );
}
