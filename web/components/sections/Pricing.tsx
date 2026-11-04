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

export function Pricing({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("pricing");
  const locale = useLocale() as Locale;
  const plans = t.raw("plans") as Plan[];
  const brandPlan = t.raw("brandPlan") as Plan;
  const signup = (kind: "brand" | "agency") => (openSignup ? `/${locale}/register?kind=${kind}` : "#waitlist");
  const [billing, setBilling] = useState<Billing>("monthly");

  const { currency, monthly } = pricing[locale];
  const format = new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 });

  return (
    <section id="pricing" className="px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />

        <Reveal className="mt-10 flex justify-center">
          <div role="radiogroup" aria-label={t("eyebrow")} className="flex rounded-full border border-line bg-surface p-1">
            {(["monthly", "yearly"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="radio"
                aria-checked={billing === option}
                onClick={() => setBilling(option)}
                className="relative rounded-full px-4 py-2 text-sm"
              >
                {billing === option ? (
                  <motion.span layoutId="billing-pill" className="absolute inset-0 rounded-full bg-white/10" />
                ) : null}
                <span className={`relative flex items-center gap-2 ${billing === option ? "text-fg" : "text-muted"}`}>
                  {t(option)}
                  {option === "yearly" ? (
                    <span className="rounded-full bg-success/15 px-2 py-0.5 text-[11px] text-success">
                      {t("yearlyBadge")}
                    </span>
                  ) : null}
                </span>
              </button>
            ))}
          </div>
        </Reveal>

        {/* The Brand plan: one company running its own campaigns. */}
        <Reveal className="mt-10">
          <div className="card flex flex-col gap-6 p-7 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-md">
              <p className="eyebrow">{t("forBrands")}</p>
              <h3 className="mt-3 text-xl font-semibold tracking-[-0.01em]">{brandPlan.name}</h3>
              <p className="mt-2 text-sm text-muted">{brandPlan.description}</p>
            </div>
            <ul className="flex flex-col gap-2 text-[15px] lg:max-w-sm">
              {brandPlan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-3">
                  <CheckIcon className="mt-0.5 shrink-0 text-violet" />
                  {feature}
                </li>
              ))}
            </ul>
            <div className="flex shrink-0 flex-col gap-3 lg:items-end">
              <p className="flex items-baseline gap-1.5">
                <span className="display text-5xl">{format.format(billing === "monthly" ? brandPricing[locale].monthly : yearlyMonthly(brandPricing[locale].monthly))}</span>
                <span className="text-sm text-muted">{t("perMonth")}</span>
              </p>
              <a href={signup("brand")} className={buttonClass("primary", "w-full lg:w-auto")}>
                {t(openSignup ? "ctaOpen" : "cta")}
              </a>
            </div>
          </div>
        </Reveal>

        <p className="eyebrow mt-12 text-center">{t("forAgencies")}</p>
        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          {plans.map((plan, i) => {
            const popular = i === POPULAR_PLAN;
            const price = billing === "monthly" ? monthly[i] : yearlyMonthly(monthly[i]);
            return (
              <Reveal key={plan.name} delay={0.06 * i} className="h-full">
                <div
                  className={`relative flex h-full flex-col rounded-[var(--card-radius)] p-7 ${
                    popular
                      ? "bg-surface-2 shadow-[0_0_0_1px_rgb(139_92_246/0.6),0_30px_90px_-30px_rgb(139_92_246/0.55)]"
                      : "card"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-xl font-semibold tracking-[-0.01em]">{plan.name}</h3>
                    {popular ? (
                      <span className="rounded-full bg-[image:var(--accent-gradient)] px-2.5 py-1 text-xs font-medium text-white">
                        {t("popular")}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 min-h-12 text-sm text-muted">{plan.description}</p>
                  <p className="mt-6 flex items-baseline gap-1.5">
                    <span className="display text-5xl">{format.format(price)}</span>
                    <span className="text-sm text-muted">{t("perMonth")}</span>
                  </p>
                  <p className="mt-1 h-5 text-xs text-subtle">{billing === "yearly" ? t("billedYearly") : ""}</p>
                  <a href={signup("agency")} className={buttonClass(popular ? "primary" : "secondary", "mt-6 w-full")}>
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
            );
          })}
        </div>
        <p className="mt-8 text-center text-sm text-subtle">{t("note")}</p>
      </div>
    </section>
  );
}
