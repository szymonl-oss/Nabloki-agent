"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import type { Benchmarks } from "@/lib/benchmarks";
import { AUTONOMY, type OutreachSettings, type Tier } from "@/lib/outreach/schemas";

const field =
  "w-full rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";
const TIERS: Tier[] = ["nano", "micro", "mid", "macro"];

function Label({ text, hint, children }: { text: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-muted">{text}</span>
      {children}
      {hint ? <span className="text-xs text-subtle">{hint}</span> : null}
    </label>
  );
}

export function OutreachSettingsForm({ value, onChange }: { value: OutreachSettings; onChange: (s: OutreachSettings) => void }) {
  const t = useTranslations("outreach.setup");
  const set = <K extends keyof OutreachSettings>(key: K, v: OutreachSettings[K]) => onChange({ ...value, [key]: v });
  const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const locale = useLocale();
  const [bench, setBench] = useState<{ benchmarks: Benchmarks; limits: Record<Tier, number> | null } | null>(null);

  // What the agency usually pays per tier, so the limits aren't a guess.
  useEffect(() => {
    if (!/^[A-Z]{3}$/.test(value.currency)) return;
    let alive = true;
    fetch(`/api/benchmarks?currency=${value.currency}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && setBench(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [value.currency]);
  const typical = (tier: Tier) => bench?.benchmarks.currency === value.currency ? bench.benchmarks.tiers.find((x) => x.tier === tier)?.typical : null;

  return (
    <div className="flex flex-col gap-8">
      <div className="grid gap-4 sm:grid-cols-2">
        <Label text={t("brandName")}>
          <input className={`${field} h-11`} value={value.brandName} onChange={(e) => set("brandName", e.target.value)} />
        </Label>
        <Label text={t("senderName")}>
          <input className={`${field} h-11`} value={value.senderName} onChange={(e) => set("senderName", e.target.value)} />
        </Label>
        <div className="sm:col-span-2">
          <Label text={t("signature")}>
            <input className={`${field} h-11`} value={value.signature} placeholder={t("signaturePlaceholder")} onChange={(e) => set("signature", e.target.value)} />
          </Label>
        </div>
        <Label text={t("offer")}>
          <select className={`${field} h-11 appearance-none`} value={value.offer} onChange={(e) => set("offer", e.target.value as OutreachSettings["offer"])}>
            {(["gifting", "paid", "affiliate", "mixed"] as const).map((o) => (
              <option key={o} value={o}>
                {t(`offers.${o}`)}
              </option>
            ))}
          </select>
        </Label>
        <Label text={t("currency")}>
          <input className={`${field} h-11 uppercase`} maxLength={3} value={value.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} />
        </Label>
        <div className="sm:col-span-2">
          <Label text={t("offerNotes")}>
            <textarea className={`${field} py-2.5`} rows={3} maxLength={1500} value={value.offerNotes} placeholder={t("offerNotesPlaceholder")} onChange={(e) => set("offerNotes", e.target.value)} />
          </Label>
        </div>
      </div>

      <fieldset>
        <legend className="mb-3 text-sm text-muted">{t("limits")}</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {TIERS.map((tier) => (
            <label key={tier} className="flex flex-col gap-1.5">
              <span className="eyebrow text-[10px]">{t(`tiers.${tier}`)}</span>
              <div className="relative">
                <input
                  type="number"
                  min={0}
                  className={`${field} h-11 pr-12`}
                  value={value.rateLimits[tier]}
                  onChange={(e) => set("rateLimits", { ...value.rateLimits, [tier]: num(e.target.value) })}
                />
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-subtle">{value.currency}</span>
              </div>
              {typical(tier) ? (
                <span className="text-xs text-subtle">
                  {t(typical(tier)!.source === "agency" ? "typicalAgency" : "typicalMarket", { amount: new Intl.NumberFormat(locale).format(typical(tier)!.amount) })}
                </span>
              ) : null}
            </label>
          ))}
        </div>
        {bench?.limits && bench.benchmarks.currency === value.currency ? (
          <button type="button" onClick={() => set("rateLimits", bench.limits!)} className="mt-3 text-sm text-violet underline-offset-4 hover:underline">
            {t(bench.benchmarks.collaborations ? "limitsFromData" : "limitsFromMarket")}
          </button>
        ) : null}
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <Label text={t("dailyLimit")}>
          <input type="number" min={1} max={200} className={`${field} h-11`} value={value.dailyLimit} onChange={(e) => set("dailyLimit", Math.max(1, num(e.target.value)))} />
        </Label>
        <Label text={t("vetoHours")} hint={t("vetoHint")}>
          <input type="number" min={0} max={72} step={0.5} className={`${field} h-11`} value={value.vetoHours} onChange={(e) => set("vetoHours", num(e.target.value))} />
        </Label>
        <Label text={t("followUps")}>
          <div className="flex gap-2">
            {[0, 1].map((i) => (
              <input
                key={i}
                type="number"
                min={1}
                max={60}
                aria-label={`${t("followUps")} ${i + 1}`}
                className={`${field} h-11`}
                value={value.followUpDays[i]}
                onChange={(e) => {
                  const days = [...value.followUpDays] as [number, number];
                  days[i] = Math.max(1, num(e.target.value));
                  set("followUpDays", days);
                }}
              />
            ))}
          </div>
        </Label>
      </div>

      <fieldset>
        <legend className="mb-3 text-sm text-muted">{t("autonomy")}</legend>
        <div className="flex flex-col gap-2">
          {(["first", "followUp", "reply"] as const).map((row) => (
            <div key={row} className="flex flex-col gap-2 rounded-2xl border border-line bg-bg/40 p-3 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-[15px]">{t(`autonomyRows.${row}`)}</span>
              <div role="radiogroup" aria-label={t(`autonomyRows.${row}`)} className="flex rounded-full border border-line bg-bg/60 p-0.5">
                {AUTONOMY.map((level) => {
                  const on = value.autonomy[row] === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => set("autonomy", { ...value.autonomy, [row]: level })}
                      className={`flex-1 rounded-full px-3 py-1.5 text-xs whitespace-nowrap transition-colors sm:text-sm ${on ? "bg-[image:var(--accent-gradient)] font-medium text-white" : "text-muted hover:text-fg"}`}
                    >
                      {t(`levels.${level}`)}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </fieldset>

      <StyleNotes value={value.styleNotes ?? []} onChange={(notes) => set("styleNotes", notes)} />

      {value.faq?.length ? (
        <fieldset>
          <legend className="mb-1 text-sm text-muted">{t("faq")}</legend>
          <p className="mb-3 text-xs text-subtle">{t("faqHint")}</p>
          <ul className="flex flex-col gap-2">
            {value.faq.map((f, i) => (
              <li key={`${f.q}-${i}`} className="flex items-start gap-3 rounded-xl border border-line bg-white/[0.02] px-3 py-2 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="text-subtle">{f.q}</p>
                  <p className="mt-0.5 whitespace-pre-line">{f.a}</p>
                </div>
                <button type="button" onClick={() => set("faq", value.faq!.filter((_, j) => j !== i))} className="shrink-0 text-xs text-coral underline-offset-4 hover:underline">
                  {t("faqRemove")}
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
    </div>
  );
}

/** House style the agent learned from edits (and anything the person adds): what it follows when writing. */
function StyleNotes({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const t = useTranslations("outreach.setup");
  const [draft, setDraft] = useState("");
  const add = () => {
    const note = draft.trim();
    if (!note || value.includes(note) || value.length >= 20) return;
    onChange([...value, note]);
    setDraft("");
  };
  return (
    <fieldset>
      <legend className="mb-1 text-sm text-muted">{t("style")}</legend>
      <p className="mb-3 text-xs text-subtle">{t("styleHint")}</p>
      {value.length ? (
        <ul className="mb-3 flex flex-wrap gap-2">
          {value.map((n) => (
            <li key={n} className="flex items-center gap-2 rounded-full border border-line bg-white/[0.03] py-1 pr-2 pl-3 text-sm">
              {n}
              <button type="button" aria-label={`${t("faqRemove")}: ${n}`} onClick={() => onChange(value.filter((x) => x !== n))} className="text-subtle hover:text-coral">
                ✕
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex gap-2">
        <input
          value={draft}
          maxLength={200}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              add();
            }
          }}
          placeholder={t("stylePlaceholder")}
          aria-label={t("style")}
          className={`${field} h-10 min-w-0 flex-1 text-sm`}
        />
        <button type="button" onClick={add} className="h-10 shrink-0 rounded-xl border border-line-strong px-3 text-sm">
          {t("styleAdd")}
        </button>
      </div>
    </fieldset>
  );
}
