"use client";

import { motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";

export function EmailDemo() {
  const t = useTranslations("email");
  const [linked, setLinked] = useState(false);

  const on = () => setLinked(true);
  const off = () => setLinked(false);

  return (
    <section className="px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} align="left" />

        <div className="mt-14 grid items-stretch gap-6 lg:grid-cols-[1.5fr_1fr]">
          <Reveal className="card overflow-hidden">
            <dl className="divide-y divide-line border-b border-line text-sm">
              <div className="flex gap-3 px-6 py-3">
                <dt className="w-14 text-subtle">{t("to")}</dt>
                <dd className="truncate">{t("toValue")}</dd>
              </div>
              <div className="flex gap-3 px-6 py-3">
                <dt className="w-14 text-subtle">{t("subject")}</dt>
                <dd className="font-medium">{t("subjectValue")}</dd>
              </div>
            </dl>
            <div className="px-6 py-6 text-[17px] leading-relaxed">
              <p>{t("greeting")}</p>
              <p className="mt-4">
                {t("before")}
                <span
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setLinked((v) => !v);
                    }
                  }}
                  onMouseEnter={on}
                  onMouseLeave={off}
                  onFocus={on}
                  onBlur={off}
                  onClick={() => setLinked((v) => !v)}
                  aria-describedby="email-source"
                  aria-pressed={linked}
                  className={`cursor-help rounded-md px-1 outline-none transition-colors [box-decoration-break:clone] [-webkit-box-decoration-break:clone] focus-visible:ring-2 focus-visible:ring-violet ${
                    linked ? "bg-violet/30 text-white" : "bg-violet/15 text-fg"
                  } underline decoration-violet/70 decoration-2 underline-offset-4`}
                >
                  {t("highlight")}
                </span>
                {t("after")}
              </p>
              <p className="mt-6 text-muted">{t("signature")}</p>
            </div>
          </Reveal>

          <Reveal delay={0.1} className="h-full">
            <motion.aside
              id="email-source"
              animate={{
                scale: linked ? 1.02 : 1,
                boxShadow: linked
                  ? "0 0 0 1px rgb(139 92 246 / 0.7), 0 24px 80px -20px rgb(139 92 246 / 0.6)"
                  : "0 0 0 1px rgb(255 255 255 / 0.08), 0 0 0 0 rgb(0 0 0 / 0)",
              }}
              transition={{ duration: 0.3 }}
              className="flex h-full flex-col rounded-[var(--card-radius)] bg-surface p-5"
            >
              <p className="eyebrow">{t("sourceLabel")}</p>
              <div className="mb-5 mt-4 flex gap-4">
                <div
                  aria-hidden
                  className="h-28 w-20 shrink-0 rounded-xl bg-[linear-gradient(160deg,#f9c9b6,#c26bd9_60%,#3b2a63)]"
                />
                <div className="min-w-0">
                  <p className="text-sm font-medium">{t("sourcePost")}</p>
                  <p className="mt-1.5 text-pretty text-sm text-muted">{t("sourceText")}</p>
                  <p className="mt-2 font-mono text-xs text-subtle">{t("sourceStats")}</p>
                </div>
              </div>
              <p className="mt-auto border-t border-line pt-3 text-xs text-subtle">{t("example")}</p>
            </motion.aside>
          </Reveal>
        </div>
      </div>
    </section>
  );
}
