"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import type { today } from "@/lib/today";
import { buttonClass } from "@/components/ui/Button";

type Today = ReturnType<typeof today>;
import { CheckIcon, PlusIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";
import { DemoGuide } from "./DemoGuide";
import { GettingStarted } from "./GettingStarted";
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

  // A brand-new agency owner starts with the welcome steps.
  const brand = workspace?.kind === "brand";
  const firstVisit = role === "owner" && onboarding !== null && !onboarding.welcomed && clients !== null && (brand || clients.length === 0) && !fromLink;
  useEffect(() => {
    if (firstVisit) router.replace("/app/welcome");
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

      {day?.guide ? <DemoGuide guide={day.guide} /> : null}

      {empty || adding ? <NewClientForm initialUrl={fromLink ?? ""} onCancel={empty ? undefined : closeForm} /> : null}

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
                <p className="text-xl font-semibold tracking-tight">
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

      {!empty && day ? (
        <section aria-labelledby="agent-title" className="flex flex-col gap-3">
          <h2 id="agent-title" className="text-lg font-semibold tracking-tight">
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
            <h2 id="campaigns-title" className="text-lg font-semibold tracking-tight">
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
            <h2 id="clients-title" className="text-lg font-semibold tracking-tight">
              {t("clients")}
            </h2>
            {!adding ? (
              <button type="button" onClick={() => setManual(true)} className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-fg">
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
