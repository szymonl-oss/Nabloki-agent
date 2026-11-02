"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import type { RunSummary } from "@/lib/summary";
import { CheckIcon, PlusIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";
import { GettingStarted } from "./GettingStarted";
import { NewClientForm } from "./NewClientForm";

const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

export function Dashboard() {
  const t = useTranslations("agency.dashboard");
  const locale = useLocale();
  const params = useSearchParams();
  const { workspace, clients, onboarding, role } = useAgency();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);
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
      fetch("/api/runs", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { runs: [] }))
        .then((d: { runs: RunSummary[] }) => alive && setRuns(d.runs))
        .catch(() => alive && setRuns((r) => r ?? []));
    load();
    const id = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // A brand-new agency owner starts with the welcome steps.
  const brand = workspace?.kind === "brand";
  const firstVisit = role === "owner" && onboarding !== null && !onboarding.welcomed && clients !== null && (brand || clients.length === 0) && !fromLink;
  useEffect(() => {
    if (firstVisit) router.replace("/app/welcome");
  }, [firstVisit, router]);

  // A brand's home is its own campaigns page.
  const brandHome = brand && !firstVisit && clients?.length ? `/app/c/${clients[0].id}` : null;
  useEffect(() => {
    if (brandHome && !fromLink) router.replace(brandHome);
  }, [brandHome, fromLink, router]);

  if (firstVisit || (brandHome && !fromLink)) return null;

  const clientName = (id: string | null) => clients?.find((c) => c.id === id)?.name ?? null;
  const decisions = (runs ?? []).filter((r) => r.needsYou > 0);
  const working = (runs ?? []).filter((r) => r.working);
  const empty = clients !== null && clients.length === 0;

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{workspace?.name ?? t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-3 max-w-2xl text-pretty text-muted">{t("subtitle")}</p>
      </header>

      <GettingStarted />

      {empty || adding ? <NewClientForm initialUrl={fromLink ?? ""} onCancel={empty ? undefined : closeForm} /> : null}

      {!empty ? (
        <section aria-labelledby="decisions-title" className="flex flex-col gap-3">
          <h2 id="decisions-title" className="text-lg font-semibold tracking-tight">
            {t("decisions")}
            {decisions.length ? <span className="ml-2 rounded-full bg-coral/15 px-2 py-0.5 text-sm text-coral">{decisions.reduce((a, r) => a + r.needsYou, 0)}</span> : null}
          </h2>
          {runs === null ? (
            <div className="h-20 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
          ) : decisions.length === 0 ? (
            <p className="card flex items-center gap-3 px-5 py-4 text-sm text-muted">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-success/15 text-success" aria-hidden>
                <CheckIcon width={14} height={14} />
              </span>
              {t("noDecisions")}
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {decisions.map((r) => (
                <li key={r.id}>
                  <Link href={`/app/${r.id}${r.deals ? "?tab=deals" : ""}`} className="card flex flex-col gap-2 px-5 py-4 transition-colors hover:border-line-strong">
                    <p className="flex flex-wrap items-center gap-2 text-sm">
                      <span className="font-medium">{clientName(r.clientId) ?? r.brand ?? host(r.url)}</span>
                      <span className="text-subtle">· {r.brand ?? host(r.url)}</span>
                      <span className="ml-auto rounded-full border border-coral/40 bg-coral/10 px-2 py-0.5 text-xs text-coral">{t("needsYou", { count: r.needsYou })}</span>
                    </p>
                    <ul className="flex flex-col gap-1 text-sm text-muted">
                      {(r.attention.length ? r.attention : [t("questions")]).slice(0, 3).map((a) => (
                        <li key={a} className="truncate">
                          → {a}
                        </li>
                      ))}
                    </ul>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {working.length ? (
        <section aria-labelledby="working-title" className="flex flex-col gap-3">
          <h2 id="working-title" className="text-lg font-semibold tracking-tight">
            {t("working")}
          </h2>
          <ul className="flex flex-wrap gap-2">
            {working.map((r) => (
              <li key={r.id}>
                <Link href={`/app/${r.id}`} className="flex items-center gap-2 rounded-full border border-success/30 bg-success/5 px-3 py-1.5 text-sm text-fg hover:bg-success/10">
                  <span className="size-1.5 animate-pulse rounded-full bg-success" />
                  {clientName(r.clientId) ?? host(r.url)}
                  <span className="text-subtle">· {t("round", { round: r.round })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {clients?.length ? (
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
