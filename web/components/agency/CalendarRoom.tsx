"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { CalendarEvent } from "@/lib/calendar";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAgency } from "./AgencyContext";
import { useCopy } from "@/components/ui/useCopy";

const KIND_STYLE: Record<CalendarEvent["kind"], string> = {
  draft_due: "border-violet/40 bg-violet/10 text-[#d8ccff]",
  publish_due: "border-success/40 bg-success/10 text-success",
  posting: "border-success/30 text-success",
  published: "border-line text-muted",
  shipped: "border-line text-muted",
  contract_sent: "border-line text-muted",
  checkpoint: "border-line-strong text-fg",
};

const dayKey = (iso: string) => iso.slice(0, 10);

function Chip({ e, compact }: { e: CalendarEvent; compact?: boolean }) {
  const t = useTranslations("agency.calendar");
  const style = e.overdue ? "border-coral/50 bg-coral/10 text-coral" : KIND_STYLE[e.kind];
  return (
    <Link
      href={`/app/${e.runId}?tab=deals&deal=${e.dealId}`}
      title={`${t(`kinds.${e.kind}`)}: ${e.creatorName} · ${e.clientName ?? ""} · ${e.campaignName}`}
      className={`block truncate rounded-lg border px-1.5 py-0.5 text-[11px] leading-tight transition-colors hover:brightness-125 ${style} ${e.done ? "line-through opacity-60" : ""} ${compact ? "" : "text-xs"}`}
    >
      {t(`short.${e.kind}`)}
      {e.day ? ` +${e.day}d` : ""} · {e.creatorName}
    </Link>
  );
}

export function CalendarRoom() {
  const t = useTranslations("agency.calendar");
  const copy = useCopy();
  const locale = useLocale();
  const toast = useToast();
  const { clients } = useAgency();
  const [data, setData] = useState<{ events: CalendarEvent[]; me: string; feed: boolean } | null>(null);
  const [cursor, setCursor] = useState(() => {
    const d = new Date();
    return { y: d.getFullYear(), m: d.getMonth() };
  });
  const [client, setClient] = useState("");
  const [mine, setMine] = useState(false);
  const [feedUrl, setFeedUrl] = useState<string | null>(null);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [openDay, setOpenDay] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/calendar", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => alive && d && setData(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const events = useMemo(
    () => (data?.events ?? []).filter((e) => (!client || e.clientId === client) && (!mine || e.assignee === data?.me)),
    [data, client, mine],
  );
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of events) map.set(dayKey(e.date), [...(map.get(dayKey(e.date)) ?? []), e]);
    return map;
  }, [events]);

  // Monday-first grid covering the whole month.
  const first = new Date(Date.UTC(cursor.y, cursor.m, 1));
  const offset = (first.getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(cursor.y, cursor.m + 1, 0)).getUTCDate();
  const cells = Array.from({ length: Math.ceil((offset + daysInMonth) / 7) * 7 }, (_, i) => new Date(Date.UTC(cursor.y, cursor.m, i - offset + 1)));
  const monthLabel = first.toLocaleDateString(locale, { month: "long", year: "numeric", timeZone: "UTC" });
  const weekdays = Array.from({ length: 7 }, (_, i) => new Date(Date.UTC(2024, 0, 1 + i)).toLocaleDateString(locale, { weekday: "short", timeZone: "UTC" }));
  const monthKey = `${cursor.y}-${String(cursor.m + 1).padStart(2, "0")}`;
  const agenda = [...byDay.entries()].filter(([k]) => k.startsWith(monthKey)).sort(([a], [b]) => a.localeCompare(b));
  const overdue = events.filter((e) => e.overdue);

  const shift = (n: number) => setCursor(({ y, m }) => ({ y: m + n < 0 ? y - 1 : m + n > 11 ? y + 1 : y, m: (m + n + 12) % 12 }));

  async function subscribe() {
    const res = await fetch(`/api/calendar/feed?locale=${locale}`, { method: "POST" });
    if (!res.ok) return toast(t("feedError"), "error");
    setFeedUrl(((await res.json()) as { url: string }).url);
  }

  return (
    <div className="flex flex-col gap-6 px-4 pt-10 pb-16 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
          {overdue.length ? <p className="mt-2 text-coral">{t("overdue", { count: overdue.length })}</p> : <p className="mt-2 text-muted">{t("subtitle")}</p>}
        </div>
        <button type="button" onClick={subscribe} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
          {t("subscribe")}
        </button>
      </header>

      {feedUrl ? (
        <div className="card flex flex-col gap-2 p-4 text-sm">
          <p className="text-muted">{t("feedHint")}</p>
          <div className="flex flex-wrap items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-lg bg-bg/70 px-3 py-2 font-mono text-xs">{feedUrl}</code>
            <button type="button" onClick={() => copy(feedUrl, t("copied"))} className={buttonClass("secondary", "h-9 px-3 text-sm")}>
              {t("copy")}
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => shift(-1)} aria-label={t("prev")} className={buttonClass("secondary", "size-10 !px-0")}>
            ‹
          </button>
          <button
            type="button"
            onClick={() => {
              const d = new Date();
              setCursor({ y: d.getFullYear(), m: d.getMonth() });
            }}
            className={buttonClass("secondary", "h-10 px-4 text-sm")}
          >
            {t("today")}
          </button>
          <button type="button" onClick={() => shift(1)} aria-label={t("next")} className={buttonClass("secondary", "size-10 !px-0")}>
            ›
          </button>
        </div>
        <h2 className="min-w-40 px-2 text-lg font-semibold capitalize tracking-[-0.01em]">{monthLabel}</h2>
        <select value={client} onChange={(e) => setClient(e.target.value)} aria-label={t("client")} className="h-10 rounded-full border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet">
          <option value="">{t("allClients")}</option>
          {clients?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={mine} onClick={() => setMine((v) => !v)} className={`h-10 rounded-full border px-3 text-sm ${mine ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted"}`}>
          {t("mine")}
        </button>
      </div>

      {!data ? (
        <div className="h-96 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-3xl border border-line md:block">
            <div className="grid grid-cols-7 border-b border-line bg-white/[0.02] text-xs text-subtle">
              {weekdays.map((w) => (
                <div key={w} className="px-2 py-2 capitalize">
                  {w}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7">
              {cells.map((d) => {
                const k = d.toISOString().slice(0, 10);
                const list = byDay.get(k) ?? [];
                const inMonth = d.getUTCMonth() === cursor.m;
                return (
                  <div key={k} className={`min-h-28 border-r border-b border-line p-1.5 [&:nth-child(7n)]:border-r-0 ${inMonth ? "" : "bg-white/[0.015] opacity-50"}`}>
                    <p className={`mb-1 text-right text-xs ${k === today ? "font-semibold text-lilac" : "text-subtle"}`}>{d.getUTCDate()}</p>
                    <div className="flex flex-col gap-1">
                      {(openDay === k ? list : list.slice(0, 3)).map((e) => (
                        <Chip key={e.id} e={e} compact />
                      ))}
                      {list.length > 3 ? (
                        <button type="button" onClick={() => setOpenDay(openDay === k ? null : k)} className="px-1 text-left text-[11px] text-subtle hover:text-fg">
                          {openDay === k ? t("less") : t("more", { count: list.length - 3 })}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <ol className="flex flex-col gap-4 md:hidden">
            {agenda.length === 0 ? <p className="card px-5 py-8 text-center text-sm text-muted">{t("empty")}</p> : null}
            {agenda.map(([k, list]) => (
              <li key={k}>
                <p className={`mb-1.5 text-sm font-medium ${k === today ? "text-lilac" : ""}`}>
                  {new Date(`${k}T00:00:00Z`).toLocaleDateString(locale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })}
                </p>
                <div className="flex flex-col gap-1.5">
                  {list.map((e) => (
                    <Chip key={e.id} e={e} />
                  ))}
                </div>
              </li>
            ))}
          </ol>
          {data.events.length === 0 ? <p className="hidden text-center text-sm text-muted md:block">{t("empty")}</p> : null}
        </>
      )}
    </div>
  );
}
