"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { useAgency } from "./AgencyContext";

const today = () => new Date().toISOString().slice(0, 10);
const active = (until: string | undefined) => Boolean(until && until >= today());

/** Holiday: the agent starts no new conversations and sends no reminders until the chosen day. */
export function AwayMode({ variant }: { variant: "banner" | "settings" }) {
  const t = useTranslations("agency.away");
  const { workspace, role, reload } = useAgency();
  const until = workspace?.away?.until;
  const on = active(until);
  const [date, setDate] = useState(() => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const owner = role === "owner";

  async function save(away: { until: string } | null) {
    setBusy(true);
    await fetch("/api/workspaces/current", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ away }) }).catch(() => null);
    await reload();
    setBusy(false);
  }
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "long" });

  if (variant === "banner") {
    if (!on) return null;
    return (
      <p role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/30 bg-amber-300/[0.07] px-4 py-3 text-sm">
        <span>{t("banner", { until: day(until!) })}</span>
        {owner ? (
          <button type="button" onClick={() => save(null)} disabled={busy} className="underline underline-offset-4 hover:text-fg">
            {t("back")}
          </button>
        ) : null}
      </p>
    );
  }
  return (
    <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="away-title">
      <h2 id="away-title" className="text-lg font-semibold tracking-[-0.01em]">
        {t("title")}
      </h2>
      <p className="text-sm text-muted">{t("hint")}</p>
      {on ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-sm">{t("onUntil", { until: day(until!) })}</span>
          {owner ? (
            <button type="button" onClick={() => save(null)} disabled={busy} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
              {t("back")}
            </button>
          ) : null}
        </div>
      ) : owner ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-sm text-muted" htmlFor="away-until">
            {t("until")}
          </label>
          <input id="away-until" type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} className="h-10 rounded-xl border border-line-strong bg-bg/70 px-3 text-sm text-fg" />
          <button type="button" onClick={() => save({ until: date })} disabled={busy || !date} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("turnOn")}
          </button>
        </div>
      ) : null}
    </section>
  );
}
