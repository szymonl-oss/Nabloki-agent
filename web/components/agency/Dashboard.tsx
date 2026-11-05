"use client";

import { openNewClient } from "./NewClientDialog";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import type { today } from "@/lib/today";
import { buttonClass } from "@/components/ui/Button";

type Today = ReturnType<typeof today> & { ai?: { share: number; over: boolean } | null };
import { CheckIcon, PlusIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";
import { DemoGuide } from "./DemoGuide";
import { GettingStarted } from "./GettingStarted";
import { PhonePush } from "@/components/app/PhonePush";
import { AwayMode } from "./AwayMode";
import { WeeklyReports } from "./WeeklyReports";
import { NewClientForm } from "./NewClientForm";

const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

export function Dashboard() {
  const t = useTranslations("agency.dashboard");
  const locale = useLocale();
  const params = useSearchParams();
  const { workspace, clients, onboarding, role } = useAgency();
  const [day, setDay] = useState<Today | null>(null);
  const router = useRouter();
  const fromLink = params.get("url");
  const [manual, setManual] = useState(false);
  // "+" in the sidebar links here with ?new=1; the landing page sends ?url=.
  const adding = manual || params.get("new") === "1" || Boolean(fromLink);
  const formRef = useRef<HTMLDivElement>(null);
  // Opened from a link: bring the form into view (the page may have been scrolled).
  useEffect(() => {
    if (adding) formRef.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  }, [adding]);
  const closeForm = () => {
    setManual(false);
    if (params.size) router.replace("/app");
  };

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`/api/today?locale=${locale}`, { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d: Today | null) => alive && d && setDay(d))
        .catch(() => {});
    load();
    const id = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [locale]);

  // The account's time zone, taken from the owner's browser once: the morning review comes at 7:00 local time.
  useEffect(() => {
    if (role !== "owner" || !workspace || workspace.timeZone) return;
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (timeZone) fetch("/api/workspaces/current", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeZone }) }).catch(() => null);
  }, [role, workspace]);

  // The person's daily minutes: the agent paces new conversations to fit them.
  const setBudget = async (timeBudgetMin: number) => {
    await fetch("/api/workspaces/current", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ timeBudgetMin }) }).catch(() => null);
    const res = await fetch(`/api/today?locale=${locale}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) setDay((await res.json()) as Today);
  };

  // A brand-new agency owner starts with the welcome steps.
  const brand = workspace?.kind === "brand";
  // Once per browser session: someone who left the welcome steps isn't sent back on every click.
  const shown = typeof window !== "undefined" && sessionStorageGet("nabloki:welcomeShown") === "1";
  const firstVisit = role === "owner" && onboarding !== null && !onboarding.welcomed && clients !== null && (brand || clients.length === 0) && !adding && !shown;
  useEffect(() => {
    if (!firstVisit) return;
    sessionStorageSet("nabloki:welcomeShown", "1");
    router.replace("/app/welcome");
  }, [firstVisit, router]);

  if (firstVisit) return null;

  const empty = clients !== null && clients.length === 0;
  const own = brand ? clients?.[0] : undefined;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{workspace?.name ?? t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-3 max-w-2xl text-pretty text-muted">{t("subtitle")}</p>
      </header>

      {empty || adding ? (
        <div ref={formRef} className="scroll-mt-24">
          <NewClientForm initialUrl={fromLink ?? ""} onCancel={empty ? undefined : closeForm} />
        </div>
      ) : null}

      {day?.guide ? <DemoGuide guide={day.guide} /> : null}

      {!empty ? <AwayMode variant="banner" /> : null}

      {!empty && day ? <EffectCard day={day} /> : null}

      {!empty ? (
        <section aria-labelledby="waiting-title" className="card flex flex-col gap-4 p-5 sm:p-6">
          <h2 id="waiting-title" className="eyebrow text-[11px]">
            {t("waitingTitle")}
          </h2>
          {day === null ? (
            <div className="h-16 animate-pulse rounded-xl bg-white/[0.03]" />
          ) : day.waiting.count === 0 ? (
            <p className="flex items-center gap-3 text-muted">
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-success/15 text-success" aria-hidden>
                <CheckIcon width={15} height={15} />
              </span>
              {t("nothingWaits")}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xl font-semibold tracking-[-0.01em]">
                  {t("waiting", { n: day.waiting.count })} <span className="text-base font-normal text-subtle">· {t("minutes", { n: day.waiting.minutes })}</span>
                </p>
                <Link href="/app/inbox?start=1" className={buttonClass("primary", "h-12 px-7")}>
                  {t("start")}
                </Link>
              </div>
              <ul className="flex flex-col gap-1.5 text-sm text-muted">
                {day.waiting.top.map((d) => (
                  <li key={d.key} className="truncate">
                    {d.urgent ? <span className="mr-1.5 text-coral">●</span> : <span className="mr-1.5 text-subtle">○</span>}
                    {d.summary}
                  </li>
                ))}
              </ul>
              <Link href="/app/inbox" className="self-start text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
                {t("seeList")}
              </Link>
            </>
          )}
        </section>
      ) : null}

      {!empty && day && day.waiting.count > 0 ? <PhonePush variant="card" /> : null}

      {!empty && day ? <WorkCard work={day.work} canEdit={role === "owner"} onChange={(n) => setBudget(n)} /> : null}

      {!empty && day?.toPay.count ? <ToPayLine toPay={day.toPay} /> : null}

      {!empty && !brand ? <WeeklyReports /> : null}

      {/* The company's monthly AI limit: a warning at 80%, and what stops at 100%. */}
      {day?.ai ? (
        <p role="status" className={`rounded-2xl border px-4 py-3 text-sm ${day.ai.over ? "border-coral/40 bg-coral/10 text-coral" : "border-amber-300/30 bg-amber-300/[0.07]"}`}>
          {t(day.ai.over ? "aiOver" : "aiWarn", { pct: Math.round(day.ai.share * 100) })}
        </p>
      ) : null}

      {!empty && day ? (
        <section aria-labelledby="agent-title" className="flex flex-col gap-3">
          <h2 id="agent-title" className="text-lg font-semibold tracking-[-0.01em]">
            {t("agentTitle")}
          </h2>
          {day.agentDid.length ? (
            <ul className="flex flex-col gap-1.5 text-muted">
              {day.agentDid.map((line) => (
                <li key={line} className="flex items-start gap-2">
                  <span className="mt-2 size-1.5 shrink-0 rounded-full bg-success" aria-hidden />
                  {line}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-subtle">{t("agentQuiet")}</p>
          )}
        </section>
      ) : null}

      {own && day && !day.campaigns.length ? (
        <Link href={`/app/c/${own.id}`} className="card flex items-center justify-between gap-3 px-5 py-4 transition-colors hover:border-line-strong">
          <span className="font-medium">{t("firstCampaign")}</span>
          <PlusIcon width={18} height={18} />
        </Link>
      ) : null}

      {!empty && day?.campaigns.length ? (
        <section aria-labelledby="campaigns-title" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="campaigns-title" className="text-lg font-semibold tracking-[-0.01em]">
              {t("campaignsTitle")}
            </h2>
            {own ? (
              <Link href={`/app/c/${own.id}`} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
                <PlusIcon width={15} height={15} />
                {t("newCampaign")}
              </Link>
            ) : null}
          </div>
          <ul className="flex flex-col gap-2">
            {day.campaigns.map((c) => (
              <li key={c.id}>
                <Link href={`/app/${c.id}${c.step > 1 ? "?tab=deals" : ""}`} className="card flex flex-col gap-2 px-5 py-4 transition-colors hover:border-line-strong">
                  <p className="flex flex-wrap items-center gap-x-2 text-sm">
                    <span className="font-medium">{c.name}</span>
                    {c.client && !brand ? <span className="text-subtle">· {c.client}</span> : null}
                    <span className="ml-auto text-xs text-subtle">{t("step", { n: c.step })}</span>
                  </p>
                  <div className="flex gap-1" aria-hidden>
                    {[1, 2, 3, 4].map((n) => (
                      <span key={n} className={`h-1 flex-1 rounded-full ${n <= c.step ? "bg-violet" : "bg-white/[0.08]"}`} />
                    ))}
                  </div>
                  {c.effect ? <p className="text-sm text-success">{c.effect}</p> : null}
                  <p className="text-sm text-muted">{c.sentence}</p>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <GettingStarted />

      {clients?.length && !brand ? (
        <section aria-labelledby="clients-title" className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 id="clients-title" className="text-lg font-semibold tracking-[-0.01em]">
              {t("clients")}
            </h2>
            {!adding ? (
              <button type="button" onClick={openNewClient} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
                <PlusIcon width={15} height={15} />
                {t("addClient")}
              </button>
            ) : null}
          </div>
          <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {clients.map((c) => (
              <li key={c.id}>
                <Link href={`/app/c/${c.id}`} className="card flex h-full flex-col gap-3 p-5 transition-colors hover:border-line-strong">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{c.name}</p>
                    <p className="truncate text-sm text-subtle">{host(c.url)}</p>
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full border border-line px-2.5 py-1 text-muted">{t("campaigns", { count: c.campaigns })}</span>
                    {c.working ? <span className="rounded-full border border-success/40 px-2.5 py-1 text-success">{t("agentWorking")}</span> : null}
                    {c.needsYou ? <span className="rounded-full border border-coral/40 bg-coral/10 px-2.5 py-1 text-coral">{t("needsYou", { count: c.needsYou })}</span> : null}
                    {c.lastRun ? <span className="ml-auto text-subtle">{new Date(c.lastRun.updatedAt).toLocaleDateString(locale)}</span> : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

const BUDGETS = [10, 15, 20, 30, 45, 60, 90, 120, 180, 240];

/** How the person's day looks: minutes of decisions against their budget, and the pace it allows. */
function WorkCard({ work, canEdit, onChange }: { work: Today["work"]; canEdit: boolean; onChange: (n: number) => void }) {
  const t = useTranslations("agency.dashboard.work");
  const over = work.headroomMin < 0;
  const pct = Math.min(100, Math.round((work.loadMin / Math.max(1, work.budgetMin)) * 100));
  return (
    <section aria-labelledby="work-title" className="card flex flex-col gap-3 p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="work-title" className="eyebrow text-[11px]">
          {t("title")}
        </h2>
        <label className="flex items-center gap-2 text-sm text-muted">
          {t("budget")}
          <select
            value={work.budgetMin}
            disabled={!canEdit}
            onChange={(e) => onChange(Number(e.target.value))}
            className="h-9 rounded-xl border border-line-strong bg-bg/70 px-2 text-sm text-fg disabled:opacity-60"
          >
            {[...new Set([...BUDGETS, work.budgetMin])].sort((a, b) => a - b).map((n) => (
              <option key={n} value={n}>
                {t("minutes", { n })}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xl font-semibold tracking-[-0.01em]">{t("load", { load: Math.round(work.loadMin), budget: work.budgetMin })}</p>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
        <div className={`h-full ${over ? "bg-coral" : "bg-success"}`} style={{ width: `${pct}%` }} />
      </div>
      <ul className="flex flex-col gap-1 text-sm text-muted">
        <li>{t("pace", { budget: work.budgetMin, perDay: work.sustainablePerDay, today: work.newContactsToday })}</li>
        {work.queued ? <li>{t("queued", { n: work.queued })}</li> : null}
        <li>{t("active", { n: work.activeDeals })}</li>
        {work.creatorWaitHours !== null ? <li className={work.creatorWaitHours > 24 ? "text-coral" : ""}>{t("wait", { h: work.creatorWaitHours })}</li> : null}
      </ul>
      {over ? <p className="rounded-xl border border-coral/30 bg-coral/[0.06] px-3 py-2 text-sm">{t("over")}</p> : null}
    </section>
  );
}

/** The effect first: what the campaigns brought and what it cost, before what waits. */
function EffectCard({ day }: { day: Today }) {
  const t = useTranslations("agency.dashboard.effect");
  const locale = useLocale();
  const e = day.effect;
  const started = day.campaigns.some((c) => c.step > 1);
  if (!e && !started) return null;
  const money = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: e!.currency, maximumFractionDigits: 0 }).format(n);
  const count = (n: number) => new Intl.NumberFormat(locale, { notation: n >= 10_000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(n);
  // Up to three results, then always what it cost.
  const tiles: [string, string][] = e
    ? [
        ...([
          e.revenue ? [t("revenue"), money(e.revenue)] : null,
          e.orders ? [t("orders"), count(e.orders)] : null,
          e.signups ? [t("signups"), count(e.signups)] : null,
          e.views ? [t("views"), count(e.views)] : null,
          [t("published"), count(e.published)],
        ].filter(Boolean) as [string, string][]).slice(0, 3),
        [t("spent"), e.spent ? money(e.spent) : "—"],
      ]
    : [];
  const lines = day.campaigns.filter((c) => c.effect);
  return (
    <section aria-labelledby="effect-title" className="card flex flex-col gap-4 p-5 sm:p-6">
      <h2 id="effect-title" className="eyebrow text-[11px]">
        {t("title")}
      </h2>
      {e ? (
        <>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {tiles.map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-line bg-bg/40 px-4 py-3">
                <dt className="text-xs text-subtle">{label}</dt>
                <dd className="mt-1 text-2xl font-semibold tracking-[-0.01em] tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
          {lines.length > 1 ? (
            <ul className="flex flex-col gap-1.5 text-sm text-muted">
              {lines.map((c) => (
                <li key={c.id}>
                  <span className="text-fg">{c.name}:</span> {c.effect}
                </li>
              ))}
            </ul>
          ) : lines[0] ? (
            <p className="text-sm text-muted">{lines[0].effect}</p>
          ) : null}
        </>
      ) : (
        <p className="text-muted">{t("soon")}</p>
      )}
    </section>
  );
}

function ToPayLine({ toPay }: { toPay: Today["toPay"] }) {
  const t = useTranslations("agency.dashboard.toPay");
  const locale = useLocale();
  const total = toPay.totals
    .map((x) => {
      try {
        return new Intl.NumberFormat(locale, { style: "currency", currency: x.currency, maximumFractionDigits: 0 }).format(x.amount);
      } catch {
        return `${x.amount} ${x.currency}`;
      }
    })
    .join(" + ");
  return (
    <Link href="/app/payments" className="card flex flex-wrap items-center justify-between gap-3 p-5 transition-colors hover:border-line-strong sm:p-6">
      <span>
        <span className="eyebrow block text-[11px]">{t("title")}</span>
        <span className="mt-1 block text-lg font-semibold tracking-[-0.01em]">{t("line", { n: toPay.count, total: total || "—" })}</span>
        {toPay.flagged ? <span className="mt-1 block text-sm text-coral">{t("flagged", { n: toPay.flagged })}</span> : null}
      </span>
      <span className="text-sm text-muted">{t("open")} →</span>
    </Link>
  );
}

// sessionStorage can be blocked (private mode, strict settings): never let that break the page.
function sessionStorageGet(key: string) {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function sessionStorageSet(key: string, value: string) {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {}
}
