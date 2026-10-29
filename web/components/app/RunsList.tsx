"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";

type RunSummary = {
  id: string;
  url: string;
  brand: string | null;
  working: boolean;
  campaigns: number;
  creators: number;
  agreed: number;
  needsYou: number;
  demo: boolean;
  updatedAt: string;
};

export function RunsList() {
  const t = useTranslations("auth.runs");
  const locale = useLocale();
  const [runs, setRuns] = useState<RunSummary[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/runs", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { runs: [] }))
      .then((d: { runs: RunSummary[] }) => alive && setRuns(d.runs))
      .catch(() => alive && setRuns([]));
    return () => {
      alive = false;
    };
  }, []);

  if (runs === null) return null;
  return (
    <section aria-labelledby="runs-title" className="mx-auto mt-16 w-full max-w-3xl text-left">
      <h2 id="runs-title" className="text-lg font-semibold tracking-tight">
        {t("title")}
      </h2>
      {runs.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{t("empty")}</p>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {runs.map((r) => (
            <li key={r.id}>
              <Link
                href={r.agreed || r.needsYou ? `/app/${r.id}/outreach` : `/app/${r.id}`}
                className="card flex flex-col gap-2 px-5 py-4 transition-colors hover:border-line-strong sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium">
                    {r.brand ?? r.url.replace(/^https?:\/\//, "")}
                    {r.demo ? <span className="ml-2 rounded-full border border-violet/40 px-2 py-0.5 text-[11px] text-[#c4b5fd]">{t("demo")}</span> : null}
                  </p>
                  <p className="truncate text-sm text-subtle">
                    {t("creators", { campaigns: r.campaigns, creators: r.creators })} · {new Date(r.updatedAt).toLocaleDateString(locale)}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2 text-xs">
                  {r.working ? <span className="rounded-full border border-success/40 px-2.5 py-1 text-success">{t("working")}</span> : null}
                  {r.needsYou ? <span className="rounded-full border border-coral/40 bg-coral/10 px-2.5 py-1 text-coral">{t("needsYou", { count: r.needsYou })}</span> : null}
                  {r.agreed ? <span className="rounded-full border border-line-strong px-2.5 py-1 text-fg">{t("agreed", { count: r.agreed })}</span> : null}
                </div>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
