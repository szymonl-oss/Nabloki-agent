"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import type { Run } from "@/lib/agent/schemas";
import { defaultSettings } from "@/lib/outreach/policy";
import { outreachSettingsSchema, type OutreachSettings } from "@/lib/outreach/schemas";
import { buttonClass } from "@/components/ui/Button";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { OutreachSettingsForm } from "./OutreachSettingsForm";
import { IndustryRules } from "./IndustryRules";
import { categoriesOf, rulesFor } from "@/lib/rules";

export function OutreachSetup({ run, defaults, onStarted }: { run: Run; defaults?: OutreachSettings | null; onStarted: (run: Run) => void }) {
  const t = useTranslations("outreach");
  const liked = useMemo(() => run.creators.filter((c) => !c.archived && c.vote === "up"), [run]);
  const [selected, setSelected] = useState<Set<string>>(() => new Set(liked.map((c) => c.id)));
  // The client's saved limits come first; otherwise sensible defaults for the brand.
  const [settings, setSettings] = useState<OutreachSettings>(() =>
    defaults ?? defaultSettings({
      brand: run.brand!,
      currency: run.campaigns.find((c) => !c.archived)?.budget.currency ?? (run.locale === "pl" ? "PLN" : "EUR"),
      locale: run.locale,
    }),
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Without the client's own limits, start from what the agency (or the market) usually pays,
  // so "Start" works with one click; everything stays editable below.
  const [suggested, setSuggested] = useState(false);
  useEffect(() => {
    if (defaults) return;
    let alive = true;
    fetch(`/api/benchmarks?currency=${settings.currency}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { limits: OutreachSettings["rateLimits"] | null } | null) => {
        if (!alive || !d?.limits) return;
        setSettings((s) => ({ ...s, rateLimits: d.limits! }));
        setSuggested(true);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // Once, for the starting currency.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Regulated industries: a banned one can't start; the others wait for the person's confirmation above.
  const rulesBlock = (() => {
    if (!run.brand) return null;
    const chosen = settings.rules?.categories ?? categoriesOf(run.brand);
    const market = [run.brand.market?.country ?? "US", run.brand.market?.language ?? run.locale] as const;
    if (rulesFor([...chosen, ...(run.brand.regulated ?? [])], ...market).some((r) => r.banned)) return "category_banned" as const;
    return rulesFor(chosen, ...market).length && !settings.rules?.confirmedAt ? ("rules_not_confirmed" as const) : null;
  })();

  async function start() {
    const valid = outreachSettingsSchema.safeParse(settings);
    if (!valid.success || selected.size === 0) {
      setError(t("setup.errors.generic"));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/runs/${run.id}/outreach`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ creatorIds: [...selected], settings: valid.data }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy(false);
    if (res.ok) onStarted(data as Run);
    else setError(t(`setup.errors.${["mailbox_not_configured", "read_only", "unverified", "trial_limit", "slots_missing", "category_banned", "rules_not_confirmed"].includes(data.error ?? "") ? data.error : "generic"}`));
  }

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-balance text-[clamp(34px,5vw,60px)]">{t("setup.title")}</h1>
        <p className="mt-4 max-w-2xl text-pretty text-lg text-muted">{t("setup.subtitle")}</p>
        {suggested ? <p className="mt-3 max-w-2xl rounded-2xl border border-success/30 bg-success/5 px-4 py-3 text-sm">{t("setup.suggested")}</p> : null}
      </header>

      <section className="card p-6 sm:p-8" aria-labelledby="setup-creators">
        <h2 id="setup-creators" className="text-lg font-semibold tracking-tight">
          {t("setup.creators")} · {selected.size}
        </h2>
        {liked.length === 0 ? (
          <p className="mt-3 text-muted">{t("setup.noLiked")}</p>
        ) : (
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {liked.map((c) => (
              <li key={c.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-bg/40 px-4 py-3 hover:border-line-strong">
                  <input
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(c.id);
                      else next.delete(c.id);
                      setSelected(next);
                    }}
                    className="size-4 accent-[#8b5cf6]"
                  />
                  <span className="min-w-0 flex-1 truncate">{c.name}</span>
                  <span className="flex gap-1.5 text-muted">
                    {c.profiles.map((p) => (
                      <PlatformIcon key={p.url} platform={p.platform} size={14} />
                    ))}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </section>

      {run.brand ? <IndustryRules brand={run.brand} value={settings} onChange={setSettings} /> : null}

      <section className="card p-6 sm:p-8">
        <OutreachSettingsForm value={settings} onChange={setSettings} />
      </section>

      <div className="flex flex-col items-start gap-3">
        <button type="button" onClick={start} disabled={busy || selected.size === 0 || rulesBlock !== null} className={buttonClass("primary", "h-12 px-6 disabled:opacity-50")}>
          {busy ? t("setup.starting") : t("setup.start")}
        </button>
        {rulesBlock ? <p className="text-sm text-muted">{t(`setup.errors.${rulesBlock}`)}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-coral">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
