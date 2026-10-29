"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { isRunning, type Run } from "@/lib/agent/schemas";
import { LogoMark } from "@/components/ui/Logo";


export function AgentLog({ run }: { run: Run }) {
  const t = useTranslations("app");
  const locale = useLocale();
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const reduce = useReducedMotion();
  const working = isRunning(run.status);
  const [open, setOpen] = useState(false);
  const visible = working || open;
  const events = run.events.slice(-40);

  return (
    <section aria-label={t("feed.title")} className="card overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="relative grid size-9 place-items-center rounded-xl bg-white/[0.06]">
            <LogoMark size={20} />
            {working ? <span className="absolute -right-0.5 -top-0.5 size-2.5 animate-pulse rounded-full bg-success" /> : null}
          </span>
          <div>
            <p className="text-sm font-medium" role="status" aria-live="polite">
              {t(`status.${run.status}`)}
              {working ? "…" : ""}
            </p>
            <p className="eyebrow text-[10px]">{t("feed.title")}</p>
          </div>
        </div>
        {!working ? (
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="text-sm text-muted hover:text-fg">
            {open ? t("feed.hide") : t("feed.show")}
          </button>
        ) : null}
      </div>

      {visible ? (
        <ol className="max-h-72 overflow-y-auto border-t border-line px-5 py-4 font-mono text-[13px]">
          {events.length === 0 ? <li className="text-subtle">{t("feed.empty")}</li> : null}
          <AnimatePresence initial={false}>
            {events.map((e, i) => (
              <motion.li
                key={`${e.at}-${i}`}
                initial={reduce ? false : { opacity: 0, x: -6 }}
                animate={{ opacity: 1, x: 0 }}
                className={`flex gap-3 py-1 ${e.kind === "error" ? "text-coral" : ["brand_done", "campaigns_done", "creators_done", "verified", "questions_done"].includes(e.kind) ? "text-fg" : "text-muted"}`}
              >
                <span className="shrink-0 text-subtle">{time(e.at)}</span>
                <span className="min-w-0 break-words">
                  {t(`feed.events.${e.kind}`, {
                    detail: e.kind === "error" && e.detail ? t(`error.codes.${e.detail}`) : (e.detail ?? ""),
                    count: e.count ?? 0,
                  })}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      ) : null}
    </section>
  );
}
