"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import type { WeeklyDue } from "@/lib/reports/weekly";

/** Agencies: the weekly client reports are ready; one click sends all of them. */
export function WeeklyReports() {
  const t = useTranslations("agency.dashboard.weekly");
  const locale = useLocale();
  const [due, setDue] = useState<WeeklyDue[] | null>(null);
  const [canSend, setCanSend] = useState(false);
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [sent, setSent] = useState(0);

  useEffect(() => {
    fetch("/api/reports/weekly", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { due: WeeklyDue[]; canSend: boolean } | null) => {
        setDue(d?.due ?? []);
        setCanSend(Boolean(d?.canSend));
      })
      .catch(() => setDue([]));
  }, []);

  if (state === "sent") return <p role="status" className="rounded-2xl border border-success/30 bg-success/5 px-4 py-3 text-sm">{t("sent", { n: sent })}</p>;
  if (!due?.length) return null;

  async function send() {
    setState("sending");
    const res = await fetch(`/api/reports/weekly?locale=${locale === "en" ? "en" : "pl"}`, { method: "POST" }).catch(() => null);
    const data = res?.ok ? ((await res.json()) as { sent: number }) : null;
    if (data) {
      setSent(data.sent);
      setState("sent");
    } else setState("error");
  }

  return (
    <section aria-labelledby="weekly-title" className="card flex flex-col gap-3 p-5 sm:p-6">
      <h2 id="weekly-title" className="eyebrow text-[11px]">
        {t("title")}
      </h2>
      <p className="text-lg font-semibold tracking-tight">{t("ready", { n: due.length })}</p>
      <ul className="flex flex-col gap-1 text-sm text-muted">
        {due.map((d) => (
          <li key={d.clientId} className="truncate">
            <span className="text-fg">{d.name}</span> → {d.email} · {t("campaigns", { n: d.campaigns.length })}
          </li>
        ))}
      </ul>
      <p className="text-xs text-subtle">{t("what")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={send} disabled={!canSend || state === "sending"} className={buttonClass("primary", "h-11 px-5 disabled:opacity-50")}>
          {state === "sending" ? t("sending") : t("send", { n: due.length })}
        </button>
        {!canSend ? <span className="text-sm text-muted">{t("noMailer")}</span> : null}
        {state === "error" ? <span role="alert" className="text-sm text-coral">{t("error")}</span> : null}
      </div>
    </section>
  );
}
