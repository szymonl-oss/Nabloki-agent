"use client";

import { DownloadLink } from "@/components/ui/DownloadLink";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import type { ownerOverview } from "@/lib/admin";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";

type Overview = Awaited<ReturnType<typeof ownerOverview>>;
type Row = Overview["workspaces"][number];

function Tile({ label, value, hint, warn }: { label: string; value: string; hint?: string; warn?: boolean }) {
  return (
    <div className={`card px-4 py-3 ${warn ? "!border-coral/50" : ""}`}>
      <p className="eyebrow text-[10px]">{label}</p>
      <p className={`display mt-1 text-2xl ${warn ? "text-coral" : ""}`}>{value}</p>
      {hint ? <p className="mt-1 text-xs text-subtle">{hint}</p> : null}
    </div>
  );
}

function Section({ id, title, hint, children }: { id: string; title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3" aria-labelledby={id}>
      <div>
        <h2 id={id} className="text-xl font-semibold tracking-[-0.01em]">
          {title}
        </h2>
        {hint ? <p className="mt-1 text-sm text-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** The product owner's panel: money, companies, the agent's quality, system health and abuse. */
export function OwnerDashboard() {
  const t = useTranslations("auth.admin.owner");
  const locale = useLocale();
  const toast = useToast();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/overview", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setData((await res.json()) as Overview);
    else setError(true);
  }, []);
  useEffect(() => {
    let alive = true;
    fetch("/api/admin/overview", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Overview) => alive && setData(d))
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, []);

  const usd = (n: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "USD", maximumFractionDigits: n < 10 ? 2 : 0 }).format(n);
  const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" }) : "—");

  async function patch(row: Row, body: Record<string, unknown>) {
    const res = await fetch("/api/admin/workspaces", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id, ...body }) }).catch(() => null);
    if (res?.ok) {
      toast(t("saved"));
      load();
    } else toast(t("error"), "error");
  }

  if (error) return <p className="mx-auto mt-12 max-w-5xl text-coral">{t("loadError")}</p>;
  if (!data) return <div className="mx-auto mt-12 h-60 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;
  const { totals, money, quality, health, abuse } = data;
  const missing = health.readiness.filter((r) => r.required && !r.ok);

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-10">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        {missing.length ? <p className="mt-3 rounded-2xl border border-coral/40 bg-coral/10 px-4 py-3 text-sm text-coral">{t("notReady", { n: missing.length })}</p> : null}
      </header>

      <Section id="o-today" title={t("today")}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label={t("tiles.companies")} value={String(totals.companies)} hint={t("tiles.companiesHint", { active: totals.active, fresh: totals.newThisWeek })} />
          <Tile label={t("tiles.paying")} value={String(totals.paying)} />
          <Tile label={t("tiles.contacted")} value={String(totals.contacted)} hint={t("tiles.repliedHint", { replied: totals.replied })} />
          <Tile label={t("tiles.agreed")} value={String(totals.agreed)} hint={t("tiles.publishedHint", { published: totals.published })} />
        </dl>
      </Section>

      <Section id="o-money" title={t("money")} hint={t("moneyHint")}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Tile label={t("tiles.revenue")} value={usd(money.revenueUsd)} />
          <Tile label={t("tiles.aiCost")} value={usd(money.aiCostUsd)} hint={money.dataCostUsd ? t("tiles.dataCost", { cost: usd(money.dataCostUsd) }) : undefined} />
          <Tile label={t("tiles.margin")} value={pct(money.marginShare)} warn={money.marginShare !== null && money.marginShare < 0.8} hint={t("tiles.marginHint")} />
        </dl>
        {Object.keys(money.byTask).length ? (
          <ul className="flex flex-wrap gap-2 text-sm">
            {Object.entries(money.byTask)
              .sort((a, b) => b[1] - a[1])
              .map(([task, cost]) => (
                <li key={task} className="rounded-full border border-line px-3 py-1">
                  {t.has(`tasks.${task}`) ? t(`tasks.${task}`) : task}: <span className="font-mono">{usd(cost)}</span>
                </li>
              ))}
          </ul>
        ) : null}
      </Section>

      <Section id="o-companies" title={t("companies")} hint={t("companiesHint")}>
        <div className="card relative overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className="border-b border-line text-subtle">
              <tr>
                {(["name", "plan", "pilot", "minutes", "ai", "margin", "limit", "lastWork", "actions"] as const).map((k) => (
                  <th key={k} scope="col" className="px-3 py-3 font-normal">
                    {k === "actions" ? <span className="sr-only">{t("cols.actions")}</span> : t(`cols.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.workspaces.map((r) => (
                <tr key={r.id} className="border-b border-line align-top last:border-0">
                  <th scope="row" className="px-3 py-3 font-medium">
                    {r.name}
                    <span className="block text-xs font-normal text-subtle">
                      {r.owner ?? "—"} · {t(`kinds.${r.kind}`)} · {t("members", { n: r.members })}
                    </span>
                    {r.suspendedAt ? <span className="mt-1 inline-block rounded-full border border-coral/40 px-2 py-0.5 text-[11px] font-normal text-coral">{t("suspended")}</span> : null}
                    {r.problems ? <span className="mt-1 ml-1 inline-block rounded-full border border-amber-300/40 px-2 py-0.5 text-[11px] font-normal">{t("problemsN", { n: r.problems })}</span> : null}
                  </th>
                  <td className="px-3 py-3 text-muted">{r.plan ? t.has(`plans.${r.plan}`) ? t(`plans.${r.plan}`) : r.plan : "—"}{r.status ? <span className="block text-xs text-subtle">{t.has(`statuses.${r.status}`) ? t(`statuses.${r.status}`) : r.status}</span> : null}</td>
                  <td className="px-3 py-3 text-muted">{t("pilotLine", { contacted: r.pilot.creatorsContacted, replied: r.pilot.replied, agreed: r.pilot.agreed })}</td>
                  <td className="px-3 py-3 font-mono">{r.pilot.minutesPerDay}</td>
                  <td className={`px-3 py-3 font-mono ${r.ai.over ? "text-coral" : r.ai.warn ? "text-amber-300" : ""}`}>{usd(r.ai.used)}</td>
                  <td className={`px-3 py-3 font-mono ${r.marginShare !== null && r.marginShare < 0.8 ? "text-coral" : ""}`}>{pct(r.marginShare)}</td>
                  <td className="px-3 py-3">
                    <form
                      className="flex items-center gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = new FormData(e.currentTarget).get("limit");
                        patch(r, { aiBudgetUsd: v === "" ? null : Number(v) });
                      }}
                    >
                      <input name="limit" type="number" min={0} step={1} defaultValue={r.ai.ownLimit ?? ""} placeholder={r.ai.limit ? String(r.ai.limit) : "∞"} aria-label={t("cols.limit")} className="h-8 w-20 rounded-lg border border-line-strong bg-bg/70 px-2 text-sm" />
                      <button type="submit" className="text-xs text-violet underline underline-offset-4">
                        {t("set")}
                      </button>
                    </form>
                  </td>
                  <td className="px-3 py-3 text-muted">{date(r.lastTickAt)}</td>
                  <td className="px-3 py-3 text-right">
                    <button type="button" onClick={() => patch(r, { suspended: !r.suspendedAt })} className={buttonClass("secondary", `h-8 px-3 text-xs ${r.suspendedAt ? "" : "!border-coral/40 !text-coral"}`)}>
                      {t(r.suspendedAt ? "unsuspend" : "suspend")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <Section id="o-quality" title={t("quality")} hint={t("qualityHint")}>
        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Tile label={t("tiles.edited")} value={pct(quality.editedShare)} hint={t("tiles.editedHint", { sent: quality.sent })} />
          <Tile label={t("tiles.held")} value={String(quality.held)} />
          <Tile label={t("tiles.failed")} value={String(quality.sendFailed)} warn={quality.sendFailed > 0} />
          <Tile label={t("tiles.optedOut")} value={String(quality.optedOut)} />
        </dl>
        <h3 className="mt-2 font-medium">{t("problems")}</h3>
        {quality.problems.length ? (
          <ul className="flex flex-col gap-2">
            {quality.problems.map((p) => (
              <li key={p.id} className="card flex flex-col gap-1 px-4 py-3 text-sm">
                <p className="text-xs text-subtle">
                  {date(p.at)} · {p.by} · {p.title}
                </p>
                <p>{p.note}</p>
                {p.excerpt ? <p className="line-clamp-2 text-xs text-muted">{p.excerpt}</p> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subtle">{t("noProblems")}</p>
        )}
      </Section>

      <Section id="o-health" title={t("health")} hint={t("healthHint")}>
        <ul className="grid gap-2 sm:grid-cols-2">
          {health.readiness.map((r) => (
            <li key={r.id} className={`card flex flex-col gap-1 px-4 py-3 text-sm ${!r.ok && r.required ? "!border-coral/40" : ""}`}>
              <p className="font-medium">
                <span aria-hidden>{r.ok ? "✓" : r.required ? "✗" : "○"}</span> {locale === "pl" ? r.label.pl : r.label.en}
                {!r.ok ? <span className={`ml-2 text-xs ${r.required ? "text-coral" : "text-subtle"}`}>{t(r.required ? "required" : "optional")}</span> : null}
              </p>
              <p className="text-muted">{locale === "pl" ? r.what.pl : r.what.en}</p>
              {!r.ok ? <p className="font-mono text-xs text-subtle">{locale === "pl" ? r.how.pl : r.how.en}</p> : null}
            </li>
          ))}
        </ul>
        <BackupRow />
        <ProviderRow ai={health.ai} />
        <JevRow jev={health.jev} />
        <h3 className="mt-2 font-medium">{t("errors", { n: health.errorsToday })}</h3>
        {health.errors.length ? (
          <ul className="card divide-y divide-line text-sm">
            {health.errors.map((e) => (
              <li key={`${e.at}${e.message}`} className="px-4 py-2">
                <span className="text-xs text-subtle">{new Date(e.at).toLocaleString(locale)} · {e.where}</span>
                <span className="block break-words">{e.message}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subtle">{t("noErrors")}</p>
        )}
      </Section>

      <Section id="o-calls" title={t("calls.title", { n: data.calls.length })} hint={t("calls.hint")}>
        {data.calls.length ? (
          <ul className="card divide-y divide-line text-sm">
            {data.calls.map((c) => (
              <li key={c.email} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 px-4 py-3">
                <span>
                  <span className="font-medium">{c.name || c.email}</span>
                  {c.brand ? <span className="text-muted"> · {c.brand}</span> : null}
                  <span className="text-subtle"> · {t(`calls.roles.${c.role}`)}</span>
                </span>
                <span className="flex flex-wrap gap-x-4 text-muted">
                  <a href={`mailto:${c.email}`} className="underline underline-offset-4 hover:text-fg">{c.email}</a>
                  {c.phone ? <a href={`tel:${c.phone.replace(/\s/g, "")}`} className="hover:text-fg">{c.phone}</a> : null}
                  {c.preferred ? <span>{t(`calls.when.${c.preferred}`)}</span> : null}
                  <span className="text-subtle">{date(c.createdAt)}</span>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subtle">{t("calls.none")}</p>
        )}
      </Section>

      <Section id="o-abuse" title={t("abuse")} hint={t("abuseHint")}>
        {abuse.unverified.length || abuse.heavySenders.length || abuse.optOuts.length ? (
          <ul className="flex flex-col gap-2 text-sm">
            {abuse.unverified.map((a) => (
              <li key={`u${a.id}`} className="card px-4 py-2">{t("abuseUnverified", { name: a.name, owner: a.owner ?? "—", date: date(a.createdAt) })}</li>
            ))}
            {abuse.heavySenders.map((a) => (
              <li key={`h${a.id}`} className="card !border-coral/40 px-4 py-2">{t("abuseHeavy", { name: a.name, n: a.sentToday })}</li>
            ))}
            {abuse.optOuts.map((a) => (
              <li key={`o${a.id}`} className="card !border-coral/40 px-4 py-2">{t("abuseOptOut", { name: a.name, pct: Math.round(a.share * 100) })}</li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-subtle">{t("noAbuse")}</p>
        )}
      </Section>
    </div>
  );
}

/** Which AI providers are set, and what kie.ai couldn't do (handed to Anthropic for a day). */
function ProviderRow({ ai }: { ai: Overview["health"]["ai"] }) {
  const t = useTranslations("auth.admin.owner.ai");
  if (!ai.providers.includes("kie")) return null;
  const gaps = Object.keys(ai.kieGaps) as (keyof typeof ai.kieGaps)[];
  return (
    <div className="flex flex-col gap-1 rounded-2xl border border-line px-4 py-3 text-sm">
      <p>
        <span className="font-medium">{t("title")}: </span>
        {t(ai.providers.includes("anthropic") ? "withSpare" : "kieOnly")}
      </p>
      {gaps.length ? (
        <ul className="text-muted">
          {gaps.map((g) => (
            <li key={g}>{t("gap", { what: t(`need.${g}`) })}</li>
          ))}
        </ul>
      ) : (
        <p className="text-muted">{t("noGaps")}</p>
      )}
    </div>
  );
}

/** The second model (Jev): its mode and how often it agreed with Claude, per kind of reply. */
function JevRow({ jev }: { jev: Overview["health"]["jev"] }) {
  const t = useTranslations("auth.admin.owner.jev");
  if (jev.mode === "off") return null;
  const rows = Object.entries(jev.stats.replies).sort((a, b) => b[1].total - a[1].total);
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line px-4 py-3 text-sm">
      <p>
        <span className="font-medium">{t("title")}: </span>
        {t(jev.mode === "on" ? "modeOn" : "modeShadow")}
      </p>
      {rows.length ? (
        <ul className="flex flex-wrap gap-2">
          {rows.map(([cls, r]) => {
            const ok = r.total >= jev.trustMin && r.agree / r.total >= jev.trustShare;
            return (
              <li key={cls} className={`rounded-full border px-3 py-1 text-xs ${ok ? "border-success/40" : "border-line"}`}>
                {t(`class.${cls}` as "class.other")}: {r.agree}/{r.total}
                {ok ? " ✓" : ""}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-muted">{t("noData")}</p>
      )}
      <p className="text-xs text-subtle">
        {t("summary", { settled: jev.stats.settled, checked: jev.stats.guard.checked, flagged: jev.stats.guard.flagged, share: Math.round(jev.trustShare * 100), min: jev.trustMin })}
      </p>
    </div>
  );
}

/** Backups: when the last automatic copy went out, and a download of a fresh one now. */
function BackupRow() {
  const t = useTranslations("auth.admin.owner.backup");
  const locale = useLocale();
  const [st, setSt] = useState<{ automatic: boolean; lastAt: string | null; lastOk: boolean; lastError: string | null } | null>(null);
  useEffect(() => {
    fetch("/api/admin/backup?status=1", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(setSt)
      .catch(() => {});
  }, []);
  const when = st?.lastAt ? new Date(st.lastAt).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line px-4 py-3 text-sm">
      <p>
        <span className="font-medium">{t("title")}: </span>
        {!st ? "…" : !st.automatic ? <span className="text-muted">{t("manualOnly")}</span> : st.lastOk && when ? t("last", { when }) : <span className="text-coral">{t("failed", { when: when ?? "—", error: st.lastError ?? "" })}</span>}
      </p>
      <DownloadLink href="/api/admin/backup" fallbackName="nabloki-backup.nbk" className="underline underline-offset-4 hover:text-fg">
        {t("download")}
      </DownloadLink>
    </div>
  );
}
