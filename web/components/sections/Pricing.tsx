"use client";

import { motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { Locale } from "@/i18n/routing";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { brandPricing, POPULAR_PLAN, pricing, yearlyMonthly } from "@/lib/pricing";

type Plan = { name: string; description: string; features: string[] };
type Billing = "monthly" | "yearly";
type Audience = "brand" | "agency";
type Card = { plan: Plan; price: number; popular: boolean; kind: Audience };

export function Pricing({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("pricing");
  const locale = useLocale() as Locale;
  const plans = t.raw("plans") as Plan[];
  const brandPlan = t.raw("brandPlan") as Plan;
  const signup = (kind: "brand" | "agency") => (openSignup ? `/${locale}/register?kind=${kind}` : "#waitlist");
  const [billing, setBilling] = useState<Billing>("monthly");
  // Who's looking: a brand sees its one plan, an agency the three; fewer numbers at once.
  const [audience, setAudience] = useState<Audience>("brand");

  const { currency, monthly } = pricing[locale];
  const format = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 });
  const priceOf = (m: number) => (billing === "monthly" ? m : yearlyMonthly(m));

  const cards: Card[] =
    audience === "brand"
      ? [{ plan: brandPlan, price: priceOf(brandPricing[locale].monthly), popular: false, kind: "brand" }]
      : plans.map((plan, i) => ({ plan, price: priceOf(monthly[i]), popular: i === POPULAR_PLAN, kind: "agency" as const }));

  return (
    <section id="pricing" className="border-y border-line bg-white/[0.015] px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />

        <Reveal className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Toggle
            label={t("eyebrow")}
            id="audience-pill"
            value={audience}
            onChange={setAudience}
            options={[
              { id: "brand", label: t("forBrands") },
              { id: "agency", label: t("forAgencies") },
            ]}
          />
          <Toggle
            label={t("monthly")}
            id="billing-pill"
            value={billing}
            onChange={setBilling}
            options={[
              { id: "monthly", label: t("monthly") },
              { id: "yearly", label: t("yearly"), badge: t("yearlyBadge") },
            ]}
          />
        </Reveal>

        <div className={`mt-10 grid gap-4 ${cards.length === 1 ? "mx-auto max-w-md" : "lg:grid-cols-3"}`}>
          {cards.map(({ plan, price, popular, kind }, i) => (
            <Reveal key={plan.name} delay={0.06 * i} className="h-full">
              <div
                className={`relative flex h-full flex-col rounded-[var(--card-radius)] p-7 ${
                  popular ? "bg-surface-2 shadow-[0_0_0_1px_rgb(139_92_246/0.6),0_30px_90px_-30px_rgb(139_92_246/0.55)]" : "card"
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-xl font-semibold tracking-[-0.01em]">{plan.name}</h3>
                  {popular ? (
                    <span className="rounded-full bg-[image:var(--accent-gradient)] px-2.5 py-1 text-xs font-medium text-white">{t("popular")}</span>
                  ) : null}
                </div>
                <p className="mt-2 min-h-10 text-sm text-muted">{plan.description}</p>
                <p className="mt-6 flex items-baseline gap-1.5 whitespace-nowrap">
                  <span className="display text-5xl tabular-nums">{format.format(price)}</span>
                  <span className="text-sm text-muted">{t("perMonth")}</span>
                </p>
                <p className="mt-1 h-5 text-xs text-subtle">{billing === "yearly" ? t("billedYearly") : ""}</p>
                <a href={signup(kind)} className={buttonClass(popular || cards.length === 1 ? "primary" : "secondary", "mt-6 w-full")}>
                  {t(openSignup ? "ctaOpen" : "cta")}
                </a>
                <ul className="mt-7 flex flex-col gap-3 text-[15px]">
                  {plan.features.map((feature) => (
                    <li key={feature} className="flex items-start gap-3">
                      <CheckIcon className="mt-0.5 shrink-0 text-violet" />
                      {feature}
                    </li>
                  ))}
                </ul>
              </div>
            </Reveal>
          ))}
        </div>
        <p className="mt-8 text-center text-sm text-subtle">{t("note")}</p>
      </div>
    </section>
  );
}

/** A two-way pill switch (who's looking, monthly or yearly). */
function Toggle<V extends string>({ label, id, value, onChange, options }: { label: string; id: string; value: V; onChange: (v: V) => void; options: { id: V; label: string; badge?: string }[] }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full border border-line bg-surface p-1">
      {options.map((o) => (
        <button key={o.id} type="button" role="radio" aria-checked={value === o.id} onClick={() => onChange(o.id)} className="relative rounded-full px-4 py-2 text-sm">
          {value === o.id ? <motion.span layoutId={id} className="absolute inset-0 rounded-full bg-white/10" /> : null}
          <span className={`relative flex items-center gap-2 ${value === o.id ? "text-fg" : "text-muted"}`}>
            {o.label}
            {o.badge ? <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] text-success">{o.badge}</span> : null}
          </span>
        </button>
      ))}
    </div>
  );
}
