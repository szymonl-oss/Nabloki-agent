"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Locale } from "@/i18n/routing";
import type { Access } from "@/lib/billing";
import { brandPricing, pricing, yearlyMonthly } from "@/lib/pricing";
import { useAgency } from "./AgencyContext";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";

type Data = {
  enabled: boolean;
  access: Omit<Access, "clientLimit"> & { clientLimit: number | null };
  billing?: { plan: string; status: string; trialEndsAt: string; currentPeriodEnd: string | null; hasCustomer: boolean };
  prices?: Record<string, { month: boolean; year: boolean }>;
  clients: number;
  social?: { used: number; limit: number | null; enabled: boolean };
  owner?: boolean;
};

const PLANS = ["studio", "agency", "network"] as const;
type PlanCopy = { name: string; description: string; features: string[] };

/** Social media data (creator verification, post stats) used this month. */
function SocialUsage({ social }: { social?: Data["social"] }) {
  const t = useTranslations("agency.billing.social");
  const locale = useLocale();
  if (!social?.enabled) return null;
  const fmt = (n: number) => n.toLocaleString(locale);
  const share = social.limit ? Math.min(1, social.used / social.limit) : 0;
  return (
    <section className="card flex flex-col gap-2 p-5" aria-label={t("title")}>
      <p className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
        <span className="text-muted">{t("title")}</span>
        <span className="font-mono">{social.limit ? t("usedOf", { used: fmt(social.used), limit: fmt(social.limit) }) : t("used", { used: fmt(social.used) })}</span>
      </p>
      {social.limit ? (
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]" role="progressbar" aria-valuemin={0} aria-valuemax={social.limit} aria-valuenow={social.used}>
          <div className={`h-full rounded-full ${share >= 1 ? "bg-coral" : "bg-violet"}`} style={{ width: `${share * 100}%` }} />
        </div>
      ) : null}
      <p className="text-xs text-subtle">{t("hint")}</p>
    </section>
  );
}

export function BillingRoom() {
  const t = useTranslations("agency.billing");
  const tp = useTranslations("pricing");
  const locale = useLocale() as Locale;
  const toast = useToast();
  const params = useSearchParams();
  const [data, setData] = useState<Data | null>(null);
  const [interval, setInterval_] = useState<"month" | "year">("month");
  const [busy, setBusy] = useState<string | null>(null);
  const plans = tp.raw("plans") as { name: string; description: string; features: string[] }[];
  // A company sees the Brand plan first, then the larger plans for several brands; an agency the three agency plans.
  const { workspace } = useAgency();
  const agencyOffers = PLANS.map((plan, i) => ({ plan, monthly: pricing[locale].monthly[i], copy: plans[i] }));
  const offers: { plan: string; monthly: number; copy: PlanCopy }[] =
    workspace?.kind === "brand" ? [{ plan: "brand", monthly: brandPricing[locale].monthly, copy: tp.raw("brandPlan") as PlanCopy }, ...agencyOffers] : agencyOffers;

  useEffect(() => {
    let alive = true;
    fetch("/api/billing", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setData(d))
      .catch(() => {});
    const result = params.get("checkout");
    if (result) toast(t(result === "success" ? "checkoutSuccess" : "checkoutCancelled"), result === "success" ? "ok" : "error");
    return () => {
      alive = false;
    };
  }, [params, t, toast]);

  async function go(path: string, body?: object) {
    setBusy(path);
    const res = await fetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body ?? {}) });
    const d = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
    if (res.ok && d.url) {
      window.location.assign(d.url);
      return;
    }
    setBusy(null);
    toast(t(`errors.${d.error === "price_not_configured" ? "price" : "generic"}`), "error");
  }

  const format = new Intl.NumberFormat(locale, { style: "currency", currency: pricing[locale].currency, maximumFractionDigits: 0 });

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-8 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{t(workspace?.kind === "brand" ? "eyebrowBrand" : "eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
      </header>

      {!data ? (
        <div className="h-48 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : !data.enabled ? (
        <>
          <p className="card p-6 text-muted">{t("disabled", { clients: data.clients })}</p>
          <SocialUsage social={data.social} />
        </>
      ) : (
        <>
          <section className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6">
            <div>
              <p className="text-sm text-muted">{t("current")}</p>
              <p className="mt-1 text-2xl font-semibold tracking-tight">
                {data.billing!.plan === "trial" ? t("trial") : offers.find((o) => o.plan === data.billing!.plan)?.copy.name}
                <span className={`ml-3 rounded-full border px-2.5 py-0.5 align-middle text-xs ${data.access.readOnly ? "border-coral/40 text-coral" : "border-success/40 text-success"}`}>{t(`status.${data.access.reason ?? data.billing!.status}`)}</span>
              </p>
              <p className="mt-1 text-sm text-muted">
                {workspace?.kind === "brand" ? "" : t("clientsUsed", { used: data.clients, limit: data.access.clientLimit ?? "∞" })}
                {data.access.daysLeft !== null ? `${workspace?.kind === "brand" ? "" : " · "}${t("daysLeft", { count: data.access.daysLeft })}` : ""}
                {data.billing!.currentPeriodEnd ? ` · ${t("renews", { date: new Date(data.billing!.currentPeriodEnd).toLocaleDateString(locale) })}` : ""}
              </p>
            </div>
            {data.billing!.hasCustomer && data.owner ? (
              <button type="button" disabled={busy !== null} onClick={() => go(`/api/billing/portal?locale=${locale}`)} className={buttonClass("secondary", "disabled:opacity-60")}>
                {t("manage")}
              </button>
            ) : null}
          </section>

          <SocialUsage social={data.social} />
          {!data.owner ? <p className="text-sm text-subtle">{t("ownerOnly")}</p> : null}

          <div role="radiogroup" aria-label={t("interval")} className="flex self-start rounded-full border border-line p-1">
            {(["month", "year"] as const).map((i) => (
              <button key={i} type="button" role="radio" aria-checked={interval === i} onClick={() => setInterval_(i)} className={`h-9 rounded-full px-4 text-sm ${interval === i ? "bg-white/10 text-fg" : "text-muted"}`}>
                {i === "month" ? tp("monthly") : tp("yearly")}
                {i === "year" ? <span className="ml-2 rounded-full bg-success/15 px-2 py-0.5 text-[11px] text-success">{tp("yearlyBadge")}</span> : null}
              </button>
            ))}
          </div>

          <div className={`grid grid-cols-1 gap-4 ${offers.length > 3 ? "sm:grid-cols-2 xl:grid-cols-4" : offers.length > 1 ? "lg:grid-cols-3" : "max-w-md"}`}>
            {offers.map(({ plan, monthly, copy }) => {
              const current = data.billing!.plan === plan && data.billing!.status !== "canceled";
              const available = data.prices?.[plan]?.[interval];
              const price = interval === "month" ? monthly : yearlyMonthly(monthly);
              return (
                <div key={plan} className={`card flex flex-col gap-4 p-6 ${current ? "!border-violet/60" : ""}`}>
                  <div>
                    <h2 className="text-xl font-semibold tracking-tight">{copy.name}</h2>
                    <p className="mt-1 text-sm text-muted">{copy.description}</p>
                  </div>
                  <p className="flex items-baseline gap-1.5">
                    <span className="display text-4xl">{format.format(price)}</span>
                    <span className="text-sm text-muted">{tp("perMonth")}</span>
                  </p>
                  <ul className="flex flex-col gap-2 text-sm">
                    {copy.features.map((f) => (
                      <li key={f} className="flex gap-2">
                        <CheckIcon className="mt-0.5 shrink-0 text-violet" width={14} height={14} />
                        {f}
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    disabled={!data.owner || current || !available || busy !== null}
                    onClick={() => go("/api/billing/checkout", { plan, interval, locale })}
                    title={!available ? t("priceMissing") : undefined}
                    className={buttonClass(current ? "secondary" : "primary", "mt-auto disabled:opacity-50")}
                  >
                    {current ? t("currentPlan") : t("choose")}
                  </button>
                </div>
              );
            })}
          </div>
          <p className="text-xs text-subtle">{t("note")}</p>
        </>
      )}
    </div>
  );
}
