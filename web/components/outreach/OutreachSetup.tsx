"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import type { Run } from "@/lib/agent/schemas";
import { budgetFromBrief, defaultSettings, fitLimits } from "@/lib/outreach/policy";
import { convert } from "@/lib/markets";
import { outreachSettingsSchema, type OutreachSettings } from "@/lib/outreach/schemas";
import { buttonClass } from "@/components/ui/Button";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { OutreachSettingsForm, SlotsField } from "./OutreachSettingsForm";
import { IndustryRules } from "./IndustryRules";
import { categoriesOf, rulesFor } from "@/lib/rules";
import { GOALS, goalOf, openSlots, proposeSlots, REWARDS, rewardOf } from "@/lib/rewards";
import { kickoffSettings } from "@/lib/kickoff";

/** How many creators the agent picks on its own when the person hasn't voted yet. */
const AUTO_PICK = 5;
const lowerFirst = (s: string) => s.charAt(0).toLocaleLowerCase() + s.slice(1);
const VISIBLE = 6;
const PRESETS = {
  always: { first: "approve", followUp: "approve", reply: "approve" },
  important: { first: "approve", followUp: "veto", reply: "approve" },
  exceptions: { first: "veto", followUp: "auto", reply: "veto" },
} as const;

export function OutreachSetup({ run, defaults, clientApproval = false, onStarted }: { run: Run; defaults?: OutreachSettings | null; clientApproval?: boolean; onStarted: (run: Run) => void }) {
  const t = useTranslations("outreach");
  const locale = useLocale();
  // Liked creators first, then the best fits; nobody the person turned down.
  const candidates = useMemo(
    () => run.creators.filter((c) => !c.archived && c.vote !== "down").sort((a, b) => Number(b.vote === "up") - Number(a.vote === "up") || b.fitScore - a.fitScore),
    [run],
  );
  const liked = candidates.filter((c) => c.vote === "up");
  // The agency's client decides who is contacted: only creators with the client's 👍.
  const clientOk = (c: (typeof candidates)[number]) => !clientApproval || c.clientFeedback?.vote === "up";
  const approvedCount = candidates.filter((c) => c.clientFeedback?.vote === "up").length;
  // Without votes the agent picks the best fits itself, so starting needs no homework.
  const autoPicked = liked.length === 0 && !clientApproval;
  const [selected, setSelected] = useState<Set<string>>(() =>
    new Set((clientApproval ? candidates.filter((c) => c.clientFeedback?.vote === "up") : autoPicked ? candidates.slice(0, AUTO_PICK) : liked).map((c) => c.id)),
  );
  const [showAll, setShowAll] = useState(false);
  const [editing, setEditing] = useState(false);
  const [row, setRow] = useState<"fee" | "reward" | "goal" | "approve" | null>(null);
  // The client's saved limits come first; otherwise defaults that fit the business and the budget
  // the person wrote ("budget 5000 zł") or, failing that, the plan's smallest budget.
  const [start0] = useState(() => {
    const currency = run.campaigns.find((c) => !c.archived)?.budget.currency ?? (run.locale === "pl" ? "PLN" : "EUR");
    const active = run.campaigns.filter((c) => !c.archived && c.vote !== "down");
    // The person's answers in the chat first, then the brief, then the plan's smallest budget.
    const kick = kickoffSettings(run);
    const budget = kick.budget !== undefined ? kick.budget : (budgetFromBrief(run.input.brief ?? "") ?? (active.length ? { amount: Math.min(...active.map((c) => c.budget.small)), currency } : null));
    const creators = selected.size || AUTO_PICK;
    const total = budget ? (budget.currency ? (convert(budget.amount, budget.currency, currency) ?? budget.amount) : budget.amount) : null;
    const base = defaultSettings({ brand: run.brand!, currency, locale: run.locale, budget, creators, reward: kick.reward, goal: kick.goal });
    const settings = rewardOf(base) === "visit" ? { ...base, slots: proposeSlots(creators) } : base;
    return { settings, perCreator: total ? total / creators : null };
  });
  const [settings, setSettings] = useState<OutreachSettings>(() => defaults ?? start0.settings);
  const slotsProposed = !defaults && rewardOf(start0.settings) === "visit";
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
        setSettings((s) => ({ ...s, rateLimits: fitLimits(d.limits!, { reward: rewardOf(s), perCreator: start0.perCreator, currency: s.currency }) }));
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

  // A visit needs at least one time to offer: the one thing the agent can't guess.
  const needsSlots = rewardOf(settings) === "visit" && !openSlots(settings).length;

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
    if (res.ok) {
      onStarted(data as Run);
      // The board replaces this long screen: start reading it from the top.
      document.getElementById("preview-pane")?.scrollTo({ top: 0 });
      window.scrollTo({ top: 0 });
    }
    else {
      // Something only the settings can fix: open them.
      if (data.error === "slots_missing") setEditing(true);
      setError(t(`setup.errors.${["mailbox_not_configured", "read_only", "unverified", "trial_limit", "slots_missing", "category_banned", "rules_not_confirmed", "client_approval_missing"].includes(data.error ?? "") ? data.error : "generic"}`));
    }
  }

  const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: settings.currency, maximumFractionDigits: 0 }).format(n);
  const preset = (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).find((k) => (["first", "followUp", "reply"] as const).every((r) => PRESETS[k][r] === settings.autonomy[r]));
  function feeLine() {
    const values = Object.values(settings.rateLimits);
    const high = Math.max(...values);
    if (high === 0) return t("setup.sumNoFee", { reward: lowerFirst(t(`setup.rewards.${rewardOf(settings)}`)) });
    if (values.every((v) => v === high) && start0.perCreator) return t("setup.sumFeeBudget", { amount: money(high), n: selected.size || AUTO_PICK });
    return t("setup.sumFee", { low: money(settings.rateLimits.nano), high: money(high) });
  }
  const summary = [
    ["fee", t("setup.q1"), feeLine()],
    // A dinner or a ticket for nothing else is simply "a visit": the offer type would only add noise.
    ["reward", t("setup.q2"), settings.offer === "gifting" && rewardOf(settings) !== "product" ? t(`setup.rewards.${rewardOf(settings)}`) : `${t(`setup.offers.${settings.offer}`)} · ${t(`setup.rewards.${rewardOf(settings)}`)}`],
    ["goal", t("setup.goalQ"), t(`setup.goals.${goalOf(settings)}`)],
    ["approve", t("setup.q3"), preset ? t(`setup.presets.${preset}.label`) : t("setup.presets.custom")],
  ] as const;

  // Changing one line in place: answers to click instead of the full form.
  const market = defaultSettings({ brand: run.brand!, currency: settings.currency, locale: run.locale }).rateLimits;
  const feeSteps = settings.currency === "PLN" ? [300, 600, 1000, 2000] : [75, 150, 250, 500];
  const chip = (on: boolean) => `rounded-full border px-3 py-1.5 text-sm transition-colors ${on ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`;
  const maxFee = Math.max(...Object.values(settings.rateLimits));
  const setFee = (cap: number | null) =>
    setSettings((s) => ({ ...s, rateLimits: cap === 0 ? { nano: 0, micro: 0, mid: 0, macro: 0 } : fitLimits(market, { reward: "product", perCreator: cap, currency: s.currency }) }));
  const setReward = (reward: (typeof REWARDS)[number]) =>
    setSettings((s) => {
      const barter = reward === "visit" || reward === "event" || reward === "digital";
      const wasZero = Object.values(s.rateLimits).every((v) => v === 0);
      return {
        ...s,
        reward,
        offer: barter ? "gifting" : reward === "cash" ? "paid" : "mixed",
        rateLimits: barter ? { nano: 0, micro: 0, mid: 0, macro: 0 } : wasZero ? market : s.rateLimits,
        ...(reward === "visit" && !openSlots(s).length ? { slots: proposeSlots(selected.size || AUTO_PICK) } : {}),
      };
    });
  function choices(key: (typeof summary)[number][0]) {
    if (key === "fee")
      return (
        <>
          <button type="button" className={chip(maxFee === 0)} onClick={() => setFee(0)}>
            {t("setup.noFee")}
          </button>
          {feeSteps.map((n) => (
            <button key={n} type="button" className={chip(maxFee === n)} onClick={() => setFee(n)}>
              {t("setup.upTo", { amount: money(n) })}
            </button>
          ))}
          <button type="button" className={chip(Object.keys(market).every((k) => settings.rateLimits[k as keyof typeof market] === market[k as keyof typeof market]))} onClick={() => setFee(null)}>
            {t("setup.marketFee")}
          </button>
        </>
      );
    if (key === "reward")
      return REWARDS.map((r) => (
        <button key={r} type="button" className={chip(rewardOf(settings) === r)} onClick={() => setReward(r)}>
          {t(`setup.rewards.${r}`)}
        </button>
      ));
    if (key === "goal")
      return GOALS.map((g) => (
        <button key={g} type="button" className={chip(goalOf(settings) === g)} onClick={() => setSettings((s) => ({ ...s, goal: g }))}>
          {t(`setup.goals.${g}`)}
        </button>
      ));
    return (Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
      <button key={k} type="button" className={chip(preset === k)} onClick={() => setSettings((s) => ({ ...s, autonomy: { ...PRESETS[k] } }))}>
        {t(`setup.presets.${k}.label`)}
      </button>
    ));
  }
  const shown = showAll ? candidates : candidates.slice(0, Math.max(VISIBLE, selected.size));

  return (
    <div className="flex flex-col gap-6">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-balance text-[clamp(34px,5vw,60px)]">{t("setup.title")}</h1>
        <p className="mt-4 max-w-2xl text-pretty text-lg text-muted">{t("setup.subtitle")}</p>
      </header>

      <section className="card p-6 sm:p-8" aria-labelledby="setup-creators">
        <h2 id="setup-creators" className="text-lg font-semibold tracking-tight">
          {t("setup.creators")} · {selected.size}
        </h2>
        {candidates.length === 0 ? (
          <p className="mt-3 text-muted">{t("setup.noLiked")}</p>
        ) : (
          <>
            {clientApproval ? (
              <p className="mt-2 text-sm text-muted">{t("setup.clientApproved", { n: approvedCount, total: candidates.length })}</p>
            ) : autoPicked ? (
              <p className="mt-2 text-sm text-muted">{t("setup.picked", { n: selected.size })}</p>
            ) : null}
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {shown.map((c) => (
                <li key={c.id}>
                  <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-line bg-bg/40 px-4 py-3 hover:border-line-strong">
                    <input
                      type="checkbox"
                      disabled={!clientOk(c)}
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
                    {clientOk(c) ? <span className="font-mono text-xs text-subtle">{t("setup.fit", { n: Math.round(c.fitScore) })}</span> : <span className="text-xs text-subtle">{t("setup.waitsForClient")}</span>}
                    <span className="flex gap-1.5 text-muted">
                      {c.profiles.map((p) => (
                        <PlatformIcon key={p.url} platform={p.platform} size={14} />
                      ))}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            {!showAll && candidates.length > shown.length ? (
              <button type="button" onClick={() => setShowAll(true)} className="mt-3 text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
                {t("setup.showAll", { n: candidates.length })}
              </button>
            ) : null}
          </>
        )}
      </section>

      {run.brand ? <IndustryRules brand={run.brand} value={settings} onChange={setSettings} /> : null}

      {/* The agent has already answered the questions; the person reads four lines and starts, or changes them. */}
      <section className="card p-6 sm:p-8" aria-labelledby="setup-summary">
        <h2 id="setup-summary" className="text-lg font-semibold tracking-tight">
          {t("setup.summaryTitle")}
        </h2>
        {suggested || defaults ? <p className="mt-2 text-sm text-muted">{t("setup.suggested")}</p> : null}
        <dl className="mt-4 grid gap-3 sm:grid-cols-2">
          {summary.map(([key, q, a]) => (
            <div key={key} className={`rounded-2xl border bg-bg/40 px-4 py-3 ${row === key ? "border-violet/60 sm:col-span-2" : "border-line"}`}>
              <dt className="flex items-center justify-between gap-2 text-xs text-subtle">
                {q}
                <button type="button" aria-expanded={row === key} onClick={() => setRow(row === key ? null : key)} className="shrink-0 text-xs text-muted underline-offset-4 hover:text-fg hover:underline">
                  {row === key ? t("setup.close") : t("setup.changeOne")}
                </button>
              </dt>
              <dd className="mt-1 text-[15px]">{a}</dd>
              {row === key ? (
                <dd className="mt-3 flex flex-wrap gap-2" role="group" aria-label={q}>
                  {choices(key)}
                </dd>
              ) : null}
            </div>
          ))}
        </dl>
        {rewardOf(settings) === "visit" && !editing ? (
          <div className={`mt-4 rounded-2xl border p-4 ${needsSlots ? "border-violet/50 bg-violet/5" : "border-line bg-bg/40"}`}>
            {slotsProposed && !needsSlots ? <p className="mb-3 text-sm text-muted">{t("setup.slotsProposed")}</p> : null}
            <SlotsField value={settings} onChange={setSettings} />
          </div>
        ) : null}
        <button type="button" aria-expanded={editing} onClick={() => setEditing((v) => !v)} className={buttonClass("secondary", "mt-4 h-10 px-4 text-sm")}>
          {editing ? t("setup.hideSettings") : t("setup.change")}
        </button>
        {editing ? (
          <div className="mt-6 border-t border-line pt-6">
            <OutreachSettingsForm value={settings} onChange={setSettings} />
          </div>
        ) : null}
      </section>

      <div className="flex flex-col items-start gap-3">
        <button type="button" onClick={start} disabled={busy || selected.size === 0 || rulesBlock !== null || needsSlots} className={buttonClass("primary", "h-12 px-6 disabled:opacity-50")}>
          {busy ? t("setup.starting") : t("setup.start")}
        </button>
        {clientApproval && selected.size === 0 ? <p className="text-sm text-muted">{t("setup.errors.client_approval_missing")}</p> : rulesBlock ? <p className="text-sm text-muted">{t(`setup.errors.${rulesBlock}`)}</p> : needsSlots ? <p className="text-sm text-muted">{t("setup.needsSlots")}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-coral">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  );
}
