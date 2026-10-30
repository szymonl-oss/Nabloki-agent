"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { Collaboration, Phase } from "@/lib/collabs";
import { useAgency } from "./AgencyContext";

const PHASES: Phase[] = ["contact", "negotiation", "contract", "product", "content", "publication", "settlement", "done"];
type Member = { email: string; name: string };

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

function Card({ c, members }: { c: Collaboration; members: Member[] }) {
  const t = useTranslations("agency.collabs");
  const locale = useLocale();
  const owner = members.find((m) => m.email === c.assignee);
  const late = c.overdue;
  return (
    <Link
      href={`/app/${c.runId}?tab=deals&deal=${c.id}`}
      className={`flex flex-col gap-2 rounded-2xl border bg-bg/60 p-3 text-sm transition-colors hover:border-line-strong ${c.needsYou ? "border-coral/40" : "border-line"} ${c.closed ? "opacity-60" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="min-w-0 truncate font-medium">{c.creatorName}</p>
        {owner ? (
          <span title={owner.name} className="grid size-6 shrink-0 place-items-center rounded-full bg-violet/25 text-[10px] font-semibold text-[#d8ccff]">
            {initials(owner.name)}
          </span>
        ) : null}
      </div>
      <p className="truncate text-xs text-subtle">
        {c.clientName ?? c.brand} · {c.campaignName}
      </p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {c.needsYou ? <span className="rounded-full bg-coral/15 px-2 py-0.5 text-coral">{t(`tasks.${c.task ?? "escalation"}`)}</span> : null}
        {!c.needsYou && c.task === "client_review" ? <span className="rounded-full bg-violet/20 px-2 py-0.5 text-[#d8ccff]">{t("tasks.client_review")}</span> : null}
        {c.closed ? <span className="rounded-full border border-line px-2 py-0.5 text-muted">{t(`closed.${c.status}`)}</span> : null}
        {c.fee ? (
          <span className={`rounded-full border px-2 py-0.5 ${c.feeAgreed ? "border-success/40 text-success" : "border-line text-muted"}`}>
            {new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(c.fee.amount)} {c.fee.currency}
          </span>
        ) : null}
        {c.due ? (
          <span className={`rounded-full border px-2 py-0.5 ${late ? "border-coral/40 text-coral" : "border-line text-muted"}`}>
            {t(`due.${c.due.kind}`)} {new Date(c.due.at).toLocaleDateString(locale, { day: "numeric", month: "short" })}
          </span>
        ) : null}
        {c.notes ? <span className="text-subtle">💬 {c.notes}</span> : null}
      </div>
    </Link>
  );
}

export function CollabsBoard() {
  const t = useTranslations("agency.collabs");
  const { clients } = useAgency();
  const [data, setData] = useState<{ collabs: Collaboration[]; members: Member[]; me: string } | null>(null);
  const [client, setClient] = useState("");
  const [assignee, setAssignee] = useState("");
  const [onlyMine, setOnlyMine] = useState(false);
  const [onlyDecisions, setOnlyDecisions] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"board" | "list">("board");

  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch("/api/collabs", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => alive && d && setData(d))
        .catch(() => {});
    load();
    const id = setInterval(load, 15000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const shown = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.collabs.filter(
      (c) =>
        (showClosed || !c.closed) &&
        (!client || c.clientId === client) &&
        (!assignee || (assignee === "none" ? !c.assignee : c.assignee === assignee)) &&
        (!onlyMine || c.assignee === data.me) &&
        (!onlyDecisions || c.needsYou) &&
        (!q || `${c.creatorName} ${c.campaignName} ${c.clientName ?? ""}`.toLowerCase().includes(q)),
    );
  }, [data, client, assignee, onlyMine, onlyDecisions, showClosed, query]);

  const select = "h-10 rounded-full border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet";
  const toggle = (on: boolean) => `h-10 rounded-full border px-3 text-sm ${on ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted hover:text-fg"}`;

  return (
    <div className="flex flex-col gap-6 px-4 pt-10 pb-16 sm:px-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
          <p className="mt-2 text-muted">{data ? t("summary", { count: shown.length, decisions: shown.filter((c) => c.needsYou).length }) : " "}</p>
        </div>
        <div role="radiogroup" aria-label={t("view")} className="flex rounded-full border border-line p-1">
          {(["board", "list"] as const).map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)} className={`h-8 rounded-full px-3 text-sm ${view === v ? "bg-white/10 text-fg" : "text-muted"}`}>
              {t(`views.${v}`)}
            </button>
          ))}
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("search")} aria-label={t("search")} className={`${select} w-56`} />
        <select value={client} onChange={(e) => setClient(e.target.value)} aria-label={t("client")} className={select}>
          <option value="">{t("allClients")}</option>
          {clients?.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={assignee} onChange={(e) => setAssignee(e.target.value)} aria-label={t("assignee")} className={select}>
          <option value="">{t("everyone")}</option>
          <option value="none">{t("unassigned")}</option>
          {data?.members.map((m) => (
            <option key={m.email} value={m.email}>
              {m.name}
            </option>
          ))}
        </select>
        <button type="button" aria-pressed={onlyMine} onClick={() => setOnlyMine((v) => !v)} className={toggle(onlyMine)}>
          {t("mine")}
        </button>
        <button type="button" aria-pressed={onlyDecisions} onClick={() => setOnlyDecisions((v) => !v)} className={toggle(onlyDecisions)}>
          {t("decisions")}
        </button>
        <button type="button" aria-pressed={showClosed} onClick={() => setShowClosed((v) => !v)} className={toggle(showClosed)}>
          {t("showClosed")}
        </button>
      </div>

      {!data ? (
        <div className="h-64 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : data.collabs.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 px-6 py-14 text-center">
          <p className="text-lg font-semibold">{t("emptyTitle")}</p>
          <p className="max-w-md text-muted">{t("empty")}</p>
        </div>
      ) : view === "board" ? (
        <div className="-mx-4 overflow-x-auto px-4 pb-4 sm:-mx-8 sm:px-8">
          <div className="flex min-w-max gap-3">
            {PHASES.map((phase) => {
              const list = shown.filter((c) => c.phase === phase);
              return (
                <section key={phase} aria-label={t(`phases.${phase}`)} className="flex w-72 shrink-0 flex-col gap-2 rounded-3xl border border-line bg-white/[0.015] p-2">
                  <h2 className="flex items-center justify-between px-2 pt-1 text-sm font-medium">
                    {t(`phases.${phase}`)}
                    <span className="rounded-full bg-white/[0.06] px-2 text-xs text-muted">{list.length}</span>
                  </h2>
                  <div className="flex max-h-[calc(100dvh-20rem)] flex-col gap-2 overflow-y-auto">
                    {list.map((c) => (
                      <Card key={c.id} c={c} members={data.members} />
                    ))}
                    {list.length === 0 ? <p className="px-2 py-6 text-center text-xs text-subtle">—</p> : null}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
          {shown.map((c) => (
            <li key={c.id} className="flex min-w-0 flex-col gap-1">
              <span className="eyebrow px-1 text-[10px]">{t(`phases.${c.phase}`)}</span>
              <Card c={c} members={data.members} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
