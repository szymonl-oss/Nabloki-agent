"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";

type Guide = { steps: { id: string; done: boolean; href: string }[]; next: string | null };

const HIDDEN_KEY = "nabloki:demo-guide-hidden";

/** The demo in five steps: what to click next, ticked off by what actually happened in the campaign. */
export function DemoGuide({ guide }: { guide: Guide }) {
  const t = useTranslations("agency.demoGuide");
  const [hidden, setHidden] = useState(() => {
    try {
      return typeof window !== "undefined" && window.localStorage.getItem(HIDDEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (hidden) return null;
  const done = guide.steps.filter((s) => s.done).length;
  const next = guide.steps.find((s) => s.id === guide.next);

  return (
    <section aria-labelledby="guide-title" className="card flex flex-col gap-4 border-violet/40 bg-violet/[0.06] p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-[10px]">{t("eyebrow", { done, total: guide.steps.length })}</p>
          <h2 id="guide-title" className="mt-1 text-lg font-semibold tracking-[-0.01em]">
            {next ? t("title") : t("doneTitle")}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => {
            setHidden(true);
            try {
              window.localStorage.setItem(HIDDEN_KEY, "1");
            } catch {}
          }}
          className="text-sm text-muted hover:text-fg"
        >
          {t("hide")}
        </button>
      </div>
      <ol className="flex flex-col gap-2">
        {guide.steps.map((s, i) => (
          <li key={s.id} className={`flex items-start gap-3 text-sm ${s.id === guide.next ? "text-fg" : "text-muted"}`}>
            <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full text-[11px] ${s.done ? "bg-success/20 text-success" : s.id === guide.next ? "bg-violet text-white" : "border border-line"}`} aria-hidden>
              {s.done ? <CheckIcon width={11} height={11} /> : i + 1}
            </span>
            <span className={s.done ? "line-through decoration-white/20" : ""}>
              <span className="font-medium">{t(`steps.${s.id}.title`)}</span>
              {s.id === guide.next ? <span className="block text-muted">{t(`steps.${s.id}.how`)}</span> : null}
            </span>
          </li>
        ))}
      </ol>
      {next ? (
        <Link href={next.href} className={buttonClass("primary", "h-11 self-start px-5 text-sm")}>
          {t(`steps.${next.id}.cta`)}
        </Link>
      ) : (
        <p className="text-sm text-muted">{t("doneText")}</p>
      )}
    </section>
  );
}
