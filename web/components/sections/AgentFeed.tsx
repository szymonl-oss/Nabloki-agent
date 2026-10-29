"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { CheckIcon, HashIcon } from "@/components/ui/icons";
import { LogoMark } from "@/components/ui/Logo";

type FeedItem = { time: string; title: string; meta: string };

const STEP_MS = 900;
const AUTO_APPROVE_MS = 2600;

export function AgentFeed() {
  const t = useTranslations("feed");
  const items = t.raw("items") as FeedItem[];
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });
  const reduce = useReducedMotion();

  const [shown, setShown] = useState(0);
  const [approved, setApproved] = useState(false);

  // Reveal messages one by one once the feed scrolls into view.
  useEffect(() => {
    if (!inView || shown >= items.length) return;
    if (reduce) {
      const id = setTimeout(() => setShown(items.length), 0);
      return () => clearTimeout(id);
    }
    const id = setTimeout(() => setShown((n) => n + 1), shown === 0 ? 300 : STEP_MS);
    return () => clearTimeout(id);
  }, [inView, reduce, shown, items.length]);

  // If the visitor doesn't click, approve on their behalf to finish the story.
  useEffect(() => {
    if (approved || shown < items.length) return;
    const id = setTimeout(() => setApproved(true), reduce ? 0 : AUTO_APPROVE_MS);
    return () => clearTimeout(id);
  }, [reduce, approved, shown, items.length]);

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-4xl text-left">
      <div aria-hidden className="absolute -inset-px -z-10 rounded-[28px] bg-[linear-gradient(140deg,rgb(139_92_246/0.5),transparent_35%,transparent_65%,rgb(255_122_89/0.4))]" />
      <div className="overflow-hidden rounded-[27px] border border-line bg-surface/95 shadow-[0_40px_120px_-40px_rgb(139_92_246/0.45)]">
        {/* Window chrome */}
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <div className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
          </div>
          <span className="eyebrow ml-1 truncate">{t("label")}</span>
        </div>

        <div className="grid sm:grid-cols-[180px_1fr]">
          <aside className="hidden border-r border-line p-4 sm:block" aria-hidden>
            <p className="eyebrow mb-3 text-[10px]">Slack</p>
            <p className="flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2 py-1.5 text-sm text-fg">
              <HashIcon width={14} height={14} />
              {t("channel").replace("#", "")}
            </p>
            <p className="mt-1 flex items-center gap-1.5 px-2 py-1.5 text-sm text-subtle">
              <HashIcon width={14} height={14} />
              general
            </p>
          </aside>

          <ol className="flex min-h-[420px] flex-col gap-4 p-4 sm:p-6" aria-live="polite">
            <AnimatePresence initial={false}>
              {items.slice(0, shown).map((item, i) => {
                const isLast = i === items.length - 1;
                return (
                  <motion.li
                    key={item.time}
                    initial={reduce ? false : { opacity: 0, y: 10, filter: "blur(4px)" }}
                    animate={{ opacity: 1, y: 0, filter: "blur(0px)" }}
                    transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                    className="flex gap-3"
                  >
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/[0.06]">
                      <LogoMark size={20} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-2 text-sm">
                        <span className="font-semibold">{t("agent")}</span>
                        <span className="rounded bg-white/10 px-1 py-px font-mono text-[10px] text-muted">APP</span>
                        <span className="font-mono text-xs text-subtle">{item.time}</span>
                      </p>
                      <p className="mt-0.5 text-[15px] text-fg">{item.title}</p>
                      <p className="mt-0.5 text-sm text-muted">{item.meta}</p>

                      {isLast ? (
                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <AnimatePresence mode="wait" initial={false}>
                            {approved ? (
                              <motion.span
                                key="done"
                                initial={{ opacity: 0, scale: 0.96 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="inline-flex items-center gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success"
                              >
                                <CheckIcon />
                                {t("approved")}
                              </motion.span>
                            ) : (
                              <motion.div key="actions" exit={{ opacity: 0 }} className="flex gap-2">
                                <button
                                  type="button"
                                  onClick={() => setApproved(true)}
                                  className="relative rounded-lg bg-success px-3 py-2 text-sm font-medium text-bg transition hover:brightness-110"
                                >
                                  <span className="absolute inset-0 animate-ping rounded-lg bg-success/40" aria-hidden />
                                  <span className="relative">{t("approve")}</span>
                                </button>
                                <button
                                  type="button"
                                  className="rounded-lg border border-line-strong px-3 py-2 text-sm text-fg hover:bg-white/5"
                                >
                                  {t("edit")}
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      ) : null}
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ol>
        </div>
      </div>
    </div>
  );
}
