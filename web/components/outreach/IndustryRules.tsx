"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { BrandProfile } from "@/lib/agent/schemas";
import type { OutreachSettings } from "@/lib/outreach/schemas";
import { categoriesOf, RULE_CATEGORIES, rulesFor, type RuleCategory } from "@/lib/rules";

/**
 * Industries with legal limits: what the agent found, the rules it will follow, and the
 * person's one-time confirmation before the start. A banned one can't start at all.
 */
export function IndustryRules({ brand, value, onChange }: { brand: BrandProfile; value: OutreachSettings; onChange: (s: OutreachSettings) => void }) {
  const t = useTranslations("outreach.rules");
  const locale = useLocale();
  const pl = locale === "pl";
  const detected = categoriesOf(brand);
  const chosen = value.rules?.categories ?? detected;
  const country = brand.market?.country ?? "US";
  const rules = rulesFor(chosen, country, brand.market?.language ?? locale);
  const banned = rulesFor([...chosen, ...(brand.regulated ?? [])], country, brand.market?.language ?? locale).filter((r) => r.banned);
  const confirmed = Boolean(value.rules?.confirmedAt);
  const set = (categories: RuleCategory[], confirmedAt: string | null) => onChange({ ...value, rules: confirmedAt ? { categories, confirmedAt } : { categories, confirmedAt: "" } });
  // Nothing found: one line, with the industries a click away in case the agent missed one.
  const [open, setOpen] = useState(false);
  const quiet = !chosen.length && !banned.length && !open;
  const toggle = (c: RuleCategory) => set(chosen.includes(c) ? chosen.filter((x) => x !== c) : [...chosen, c], null);

  return (
    <section className={`card flex flex-col gap-4 p-6 sm:p-8 ${banned.length ? "!border-coral/50" : rules.length && !confirmed ? "!border-violet/50" : ""}`} aria-labelledby="rules-title">
      <div>
        <h2 id="rules-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{rules.length ? t("found", { country }) : t("none")}</p>
        {quiet ? (
          <button type="button" onClick={() => setOpen(true)} className="mt-2 text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
            {t("pick")}
          </button>
        ) : null}
      </div>

      {quiet ? null : <div className="flex flex-wrap gap-2" role="group" aria-label={t("categories")}>
        {RULE_CATEGORIES.map((c) => {
          const on = chosen.includes(c);
          const label = rulesFor([c], country, locale)[0].label;
          return (
            <button
              key={c}
              type="button"
              aria-pressed={on}
              onClick={() => toggle(c)}
              className={`rounded-full border px-3 py-1.5 text-sm transition-colors ${on ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
            >
              {pl ? label.pl : label.en}
              {detected.includes(c) ? <span className="ml-1 text-xs text-subtle">· {t("detected")}</span> : null}
            </button>
          );
        })}
      </div>}

      {banned.length ? (
        <div role="alert" className="rounded-2xl border border-coral/40 bg-coral/10 px-4 py-3 text-sm">
          <p className="font-medium text-coral">{t("bannedTitle")}</p>
          <ul className="mt-1 list-disc pl-5">
            {banned.map((r) => (
              <li key={r.category}>{pl ? r.banned!.pl : r.banned!.en}</li>
            ))}
          </ul>
        </div>
      ) : rules.length ? (
        <>
          <ul className="flex flex-col gap-3">
            {rules.map((r) => (
              <li key={r.category} className="rounded-2xl border border-line px-4 py-3 text-sm">
                <p className="font-medium">{pl ? r.label.pl : r.label.en}</p>
                <ul className="mt-1 list-disc pl-5 text-muted">
                  {r.minAge ? <li>{t("age", { age: r.minAge })}</li> : null}
                  {r.disclaimers.map((d) => (
                    <li key={d}>{t("disclaimer", { text: d })}</li>
                  ))}
                  {r.bannedClaims.map((c) => (
                    <li key={c.label.en}>{t("claim", { label: pl ? c.label.pl : c.label.en })}</li>
                  ))}
                  {r.notes.map((n) => (
                    <li key={n.en}>{pl ? n.pl : n.en}</li>
                  ))}
                  {r.needsLegal ? <li className="text-fg">{t("legal")}</li> : null}
                </ul>
              </li>
            ))}
          </ul>
          <label className="flex items-start gap-3 rounded-2xl border border-line-strong px-4 py-3 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => set(chosen, e.target.checked ? new Date().toISOString() : null)} className="mt-0.5 size-4 accent-[#8b5cf6]" />
            <span>{t("confirm")}</span>
          </label>
          <p className="text-xs text-subtle">{t("disclaimerNote")}</p>
        </>
      ) : null}
    </section>
  );
}
