"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { Platform } from "@/lib/agent/schemas";
import { resultScore, type RosterEntry } from "@/lib/creators/score";
import { PlatformIcon } from "@/components/app/PlatformIcon";

type Row = Omit<RosterEntry, "email" | "appearances"> & { hasEmail: boolean; campaigns: number; deals: number };
const compact = (n: number, locale: string) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);

/** The agency's creator database: everyone proposed or worked with, across clients. */
export function CreatorsRoom() {
  const t = useTranslations("agency.creators");
  const ta = useTranslations("app");
  const locale = useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [query, setQuery] = useState("");
  const [platform, setPlatform] = useState<Platform | "">("");
  const [filter, setFilter] = useState<"all" | "best" | "worked" | "ambassador" | "blacklist">("all");

  useEffect(() => {
    let alive = true;
    fetch("/api/creators", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { creators: [] }))
      .then((d: { creators: Row[] }) => alive && setRows(d.creators))
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, []);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = (rows ?? []).filter(
      (r) =>
        (!q || `${r.name} ${r.niches.join(" ")} ${r.tags.join(" ")} ${r.clients.map((c) => c.name).join(" ")}`.toLowerCase().includes(q)) &&
        (!platform || r.profiles.some((p) => p.platform === platform)) &&
        (filter === "all" ? !r.blacklisted : filter === "best" ? Boolean(r.results) && !r.blacklisted : filter === "worked" ? r.worked : filter === "ambassador" ? r.label === "ambassador" : r.blacklisted),
    );
    // Best results first: the agent's rating, then sales and reach per money spent.
    return filter === "best" ? list.sort((a, b) => resultScore(b) - resultScore(a)) : list;
  }, [rows, query, platform, filter]);

  const field = "h-10 rounded-full border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet";

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-10 pb-16 sm:px-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} className={`${field} w-64`} />
        <select value={platform} onChange={(e) => setPlatform(e.target.value as Platform | "")} aria-label={t("platform")} className={field}>
          <option value="">{t("allPlatforms")}</option>
          {(["youtube", "tiktok", "instagram", "facebook", "x"] as const).map((p) => (
            <option key={p} value={p}>
              {ta(`platforms.${p}`)}
            </option>
          ))}
        </select>
        <div role="radiogroup" aria-label={t("filter")} className="flex flex-wrap gap-1">
          {(["all", "best", "worked", "ambassador", "blacklist"] as const).map((f) => (
            <button
              key={f}
              type="button"
              role="radio"
              aria-checked={filter === f}
              onClick={() => setFilter(f)}
              className={`h-10 rounded-full border px-3 text-sm ${filter === f ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted hover:text-fg"}`}
            >
              {t(`filters.${f}`)}
            </button>
          ))}
        </div>
      </div>

      {rows === null ? (
        <div className="h-64 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : shown.length === 0 ? (
        <p className="card px-6 py-10 text-center text-muted">{rows.length ? t("noMatch") : t("empty")}</p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((r) => {
            const reach = r.profiles.reduce((a, p) => a + (p.followers ?? 0), 0);
            return (
              <li key={r.key} className="min-w-0">
                <Link href={`/app/creators/${r.key}`} className={`card flex h-full flex-col gap-3 p-4 transition-colors hover:border-line-strong ${r.blacklisted ? "opacity-60" : ""}`}>
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-medium">{r.name}</p>
                      <p className="truncate text-xs text-subtle">
                        {r.tiers.map((x) => ta(`creator.tiers.${x}`)).join(" / ")} · {r.niches.slice(0, 2).join(", ")}
                      </p>
                    </div>
                    <span className="flex shrink-0 gap-1 text-muted">
                      {[...new Set(r.profiles.map((p) => p.platform))].map((p) => (
                        <PlatformIcon key={p} platform={p} size={14} />
                      ))}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5 text-xs">
                    {reach ? <span className="rounded-full border border-line px-2 py-0.5 text-muted">{compact(reach, locale)}</span> : null}
                    <span className="rounded-full border border-line px-2 py-0.5 text-muted">{t("campaigns", { count: r.campaigns })}</span>
                    {r.worked ? <span className="rounded-full border border-success/40 px-2 py-0.5 text-success">{t("worked")}</span> : null}
                    {r.results ? (
                      <span className="rounded-full border border-success/40 px-2 py-0.5 text-success">
                        {r.results.roas ? t("result.roas", { x: r.results.roas.toLocaleString(locale) }) : r.results.conversions ? t("result.signups", { n: r.results.conversions }) : t("result.views", { n: compact(r.results.views, locale) })}
                      </span>
                    ) : null}
                    {r.label ? <span className="rounded-full border border-violet/40 px-2 py-0.5 text-[#c4b5fd]">{t(`labels.${r.label}`)}</span> : null}
                    {r.blacklisted ? <span className="rounded-full border border-coral/40 bg-coral/10 px-2 py-0.5 text-coral">{t("blacklisted")}</span> : null}
                    {r.tags.slice(0, 3).map((tag) => (
                      <span key={tag} className="rounded-full bg-white/[0.06] px-2 py-0.5 text-muted">
                        #{tag}
                      </span>
                    ))}
                  </div>
                  {r.clients.length ? <p className="mt-auto truncate text-xs text-subtle">{r.clients.map((c) => c.name).join(", ")}</p> : null}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
