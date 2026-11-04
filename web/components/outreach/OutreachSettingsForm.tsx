"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import type { Benchmarks } from "@/lib/benchmarks";
import { AUTONOMY, type OutreachSettings, type Tier } from "@/lib/outreach/schemas";
import { GOALS, goalOf, REWARDS, rewardOf } from "@/lib/rewards";
import { collabOf, COLLABS } from "@/lib/collabTypes";

const field =
  "w-full rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";
const TIERS: Tier[] = ["nano", "micro", "mid", "macro"];
const BASE_PLN: Record<Tier, number> = { nano: 600, micro: 3000, mid: 8000, macro: 25000 };
/** Question 3: how often the person approves, as three plain choices. */
const PRESETS = {
  always: { first: "approve", followUp: "approve", reply: "approve" },
  important: { first: "approve", followUp: "veto", reply: "approve" },
  exceptions: { first: "veto", followUp: "auto", reply: "veto" },
} as const satisfies Record<string, OutreachSettings["autonomy"]>;

function Label({ text, hint, children }: { text: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-muted">{text}</span>
      {children}
      {hint ? <span className="text-xs text-subtle">{hint}</span> : null}
    </label>
  );
}

/** Visit times the creators choose from: needed before a visit campaign can start. */
export function SlotsField({ value, onChange }: { value: OutreachSettings; onChange: (s: OutreachSettings) => void }) {
  const t = useTranslations("outreach.setup");
  const locale = useLocale();
  const [slot, setSlot] = useState("");
  const slots = value.slots ?? [];
  const set = (v: string[]) => onChange({ ...value, slots: v });
  return (
    <div className="flex flex-col gap-2">
      <span className="text-sm text-muted">{t("slots")}</span>
      <div className="flex flex-wrap items-center gap-2">
        <input type="datetime-local" value={slot} onChange={(e) => setSlot(e.target.value)} aria-label={t("slots")} className={`${field} h-11 max-w-60`} />
        <button
          type="button"
          disabled={!slot || slots.includes(slot.slice(0, 16)) || slots.length >= 20}
          onClick={() => {
            set([...slots, slot.slice(0, 16)].sort());
            setSlot("");
          }}
          className="h-11 rounded-full border border-line-strong px-4 text-sm disabled:opacity-50"
        >
          {t("addSlot")}
        </button>
      </div>
      {slots.length ? (
        <ul className="flex flex-wrap gap-2">
          {slots.map((x) => (
            <li key={x} className="flex items-center gap-2 rounded-full border border-line px-3 py-1 text-sm">
              {new Date(x).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
              <button type="button" onClick={() => set(slots.filter((y) => y !== x))} aria-label={t("removeSlot")} className="text-subtle hover:text-coral">
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-xs text-coral">{t("slotsMissing")}</p>
      )}
    </div>
  );
}

/** What the creator gets, and what the agent needs for it: visit times, access codes, the event. */
function RewardFields({ value, onChange }: { value: OutreachSettings; onChange: (s: OutreachSettings) => void }) {
  const t = useTranslations("outreach.setup");
  const reward = rewardOf(value);
  const set = <K extends keyof OutreachSettings>(key: K, v: OutreachSettings[K]) => onChange({ ...value, [key]: v });
  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-sm text-muted">{t("rewardQ")}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("rewardQ")}>
        {REWARDS.map((r) => (
          <button
            key={r}
            type="button"
            role="radio"
            aria-checked={reward === r}
            onClick={() => set("reward", r)}
            className={`rounded-full border px-3.5 py-2 text-sm transition-colors ${reward === r ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
          >
            {t(`rewards.${r}`)}
          </button>
        ))}
      </div>
      <p className="text-xs text-subtle">{t(`rewardHints.${reward}`)}</p>
      {reward === "visit" || reward === "event" ? (
        <Label text={t("factsFields.where")}>
          <input className={`${field} h-11`} value={value.facts?.where ?? ""} placeholder={t("wherePlaceholder")} onChange={(e) => set("facts", { ...value.facts, where: e.target.value })} />
        </Label>
      ) : null}
      {reward === "event" ? (
        <Label text={t("factsFields.when")}>
          <input className={`${field} h-11`} value={value.facts?.when ?? ""} placeholder={t("factsPlaceholders.when")} onChange={(e) => set("facts", { ...value.facts, when: e.target.value })} />
        </Label>
      ) : null}
      {reward === "visit" ? <SlotsField value={value} onChange={onChange} /> : null}
      {reward === "digital" ? (
        <Label text={t("accessCodes")} hint={t("accessCodesHint", { n: value.accessCodes?.length ?? 0 })}>
          <textarea
            className={`${field} py-2.5 font-mono text-sm`}
            rows={3}
            value={(value.accessCodes ?? []).join("\n")}
            onChange={(e) => set("accessCodes", e.target.value.split("\n").map((x) => x.trim()).filter(Boolean).slice(0, 500))}
            placeholder={"PROMO-AB12\nhttps://app.example.com/invite/xyz"}
          />
        </Label>
      ) : null}
    </div>
  );
}

/** The kind of collaboration and its few numbers: licence length, months, commission, prize, ads from the creator's account. */
function CollabFields({ value, onChange }: { value: OutreachSettings; onChange: (s: OutreachSettings) => void }) {
  const t = useTranslations("outreach.setup");
  const collab = collabOf(value);
  const set = <K extends keyof OutreachSettings>(key: K, v: OutreachSettings[K]) => onChange({ ...value, [key]: v });
  const num = (v: string, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || min)));
  const small = `${field} h-11 max-w-32`;
  return (
    <div className="mt-2 flex flex-col gap-2">
      <p className="text-sm text-muted">{t("collabQ")}</p>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("collabQ")}>
        {COLLABS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={collab === c}
            onClick={() => set("collab", c)}
            className={`rounded-full border px-3.5 py-2 text-sm transition-colors ${collab === c ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
          >
            {t(`collabs.${c}`)}
          </button>
        ))}
      </div>
      <p className="text-xs text-subtle">{t(`collabHints.${collab}`)}</p>
      {collab === "ugc" ? (
        <Label text={t("ugcMonths")}>
          <input type="number" min={1} max={60} className={small} value={value.ugcMonths ?? 12} onChange={(e) => set("ugcMonths", num(e.target.value, 1, 60))} />
        </Label>
      ) : null}
      {collab === "ambassador" ? (
        <Label text={t("months")}>
          <input type="number" min={1} max={24} className={small} value={value.months ?? 3} onChange={(e) => set("months", num(e.target.value, 1, 24))} />
        </Label>
      ) : null}
      {collab === "affiliate" ? (
        <Label text={t("commission")}>
          <input type="number" min={1} max={80} className={small} value={value.commissionPercent ?? 10} onChange={(e) => set("commissionPercent", num(e.target.value, 1, 80))} />
        </Label>
      ) : null}
      {collab === "giveaway" ? (
        <Label text={t("prize")}>
          <input className={`${field} h-11`} value={value.giveawayPrize ?? ""} placeholder={t("prizePlaceholder")} onChange={(e) => set("giveawayPrize", e.target.value)} />
        </Label>
      ) : null}
      {collab !== "ugc" ? (
        <label className="mt-1 flex flex-wrap items-center gap-3 text-sm">
          <input type="checkbox" checked={Boolean(value.whitelistDays)} onChange={(e) => set("whitelistDays", e.target.checked ? 30 : 0)} className="size-4 accent-[#8b5cf6]" />
          <span>{t("whitelist")}</span>
          {value.whitelistDays ? (
            <span className="flex items-center gap-2 text-muted">
              <input type="number" min={1} max={365} aria-label={t("whitelistDays")} className={`${field} h-9 w-20`} value={value.whitelistDays} onChange={(e) => set("whitelistDays", num(e.target.value, 1, 365))} />
              {t("whitelistDays")}
            </span>
          ) : null}
        </label>
      ) : null}
    </div>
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
  // Question 1: one amount; per account size the agent never goes above it, nor above the market for small accounts.
  const maxFee = Math.max(...TIERS.map((tier) => value.rateLimits[tier]));
  const cap = (tier: Tier) => {
    const market = bench?.benchmarks.currency === value.currency ? bench.benchmarks.tiers.find((x) => x.tier === tier)?.market?.high : undefined;
    return market ?? Math.round(BASE_PLN[tier] / (value.currency === "PLN" ? 1 : 4.3));
  };
  const preset = (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).find((k) => (["first", "followUp", "reply"] as const).every((r) => PRESETS[k][r] === value.autonomy[r])) ?? null;
  const typical = (tier: Tier) => bench?.benchmarks.currency === value.currency ? bench.benchmarks.tiers.find((x) => x.tier === tier)?.typical : null;

  return (
    <div className="flex flex-col gap-8">
      {/* Three questions are enough to start; everything else is under "Advanced". */}
      <ol className="flex flex-col gap-6">
        <li className="flex flex-col gap-2">
          <p className="font-medium">1. {t("q1")}</p>
          <div className="relative max-w-xs">
            <input
              type="number"
              min={0}
              aria-label={t("q1")}
              className={`${field} h-12 pr-14 text-lg`}
              value={maxFee}
              onChange={(e) => {
                const n = Math.max(0, num(e.target.value));
                set("rateLimits", Object.fromEntries(TIERS.map((tier) => [tier, Math.min(n, cap(tier))])) as OutreachSettings["rateLimits"]);
              }}
            />
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-subtle">{value.currency}</span>
          </div>
          <p className="text-xs text-subtle">
            {t("q1Hint", { limits: TIERS.map((tier) => `${t(`tiers.${tier}`)}: ${new Intl.NumberFormat(locale).format(value.rateLimits[tier])}`).join(" · ") })}
          </p>
        </li>
        <li className="flex flex-col gap-2">
          <p className="font-medium">2. {t("q2")}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("q2")}>
            {(["gifting", "paid", "affiliate", "mixed"] as const).map((o) => (
              <button
                key={o}
                type="button"
                role="radio"
                aria-checked={value.offer === o}
                onClick={() => set("offer", o)}
                className={`rounded-full border px-3.5 py-2 text-sm transition-colors ${value.offer === o ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
              >
                {t(`offers.${o}`)}
              </button>
            ))}
          </div>
          <textarea className={`${field} py-2.5`} rows={2} maxLength={1500} value={value.offerNotes} placeholder={t("offerNotesPlaceholder")} aria-label={t("offerNotes")} onChange={(e) => set("offerNotes", e.target.value)} />
          <RewardFields value={value} onChange={onChange} />
          <CollabFields value={value} onChange={onChange} />
        </li>
        <li className="flex flex-col gap-2">
          <p className="font-medium">3. {t("goalQ")}</p>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("goalQ")}>
            {GOALS.map((g) => (
              <button
                key={g}
                type="button"
                role="radio"
                aria-checked={goalOf(value) === g}
                onClick={() => set("goal", g)}
                className={`rounded-full border px-3.5 py-2 text-sm transition-colors ${goalOf(value) === g ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
              >
                {t(`goals.${g}`)}
              </button>
            ))}
          </div>
          <p className="text-xs text-subtle">{t(`goalHints.${goalOf(value)}`)}</p>
          {goalOf(value) !== "reach" ? (
            <Label text={t("landingUrl")} hint={t("landingUrlHint")}>
              <input className={`${field} h-11`} value={value.landingUrl ?? ""} placeholder="https://…" inputMode="url" onChange={(e) => set("landingUrl", e.target.value)} />
            </Label>
          ) : null}
        </li>
        <li className="flex flex-col gap-2">
          <p className="font-medium">4. {t("q3")}</p>
          <div className="flex flex-col gap-2" role="radiogroup" aria-label={t("q3")}>
            {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => {
              const on = preset === k;
              return (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={on}
                  onClick={() => set("autonomy", PRESETS[k])}
                  className={`flex flex-col items-start rounded-2xl border px-4 py-3 text-left transition-colors ${on ? "border-violet bg-violet/10" : "border-line hover:border-line-strong"}`}
                >
                  <span className="text-[15px] font-medium">{t(`presets.${k}.label`)}</span>
                  <span className="text-sm text-muted">{t(`presets.${k}.hint`)}</span>
                </button>
              );
            })}
            {preset === null ? <p className="text-xs text-subtle">{t("presets.custom")}</p> : null}
          </div>
        </li>
      </ol>

      <details className="group rounded-2xl border border-line px-4 py-3">
        <summary className="cursor-pointer list-none text-sm text-muted hover:text-fg">
          <span className="mr-1 inline-block transition-transform group-open:rotate-90" aria-hidden>
            ›
          </span>
          {t("advanced")}
        </summary>
        <div className="mt-5 flex flex-col gap-8">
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
        <div className="sm:col-span-2">
          <Label text={t("senderAddress")} hint={t("senderAddressHint")}>
            <input className={`${field} h-11`} value={value.senderAddress ?? ""} maxLength={300} placeholder={t("senderAddressPlaceholder")} onChange={(e) => set("senderAddress", e.target.value)} />
          </Label>
        </div>
        <Label text={t("currency")}>
          <input className={`${field} h-11 uppercase`} maxLength={3} value={value.currency} onChange={(e) => set("currency", e.target.value.toUpperCase())} />
        </Label>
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

      <fieldset>
        <legend className="mb-1 text-sm text-muted">{t("facts")}</legend>
        <p className="mb-3 text-xs text-subtle">{t("factsHint")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          {(["gets", "when", "how", "where"] as const).map((k) => (
            <Label key={k} text={t(`factsFields.${k}`)}>
              <input
                className={`${field} h-11`}
                maxLength={k === "gets" || k === "how" ? 500 : 300}
                value={value.facts?.[k] ?? ""}
                placeholder={t(`factsPlaceholders.${k}`)}
                onChange={(e) => set("facts", { ...value.facts, [k]: e.target.value })}
              />
            </Label>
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
      </details>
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
