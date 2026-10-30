"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { ArrowRightIcon } from "@/components/ui/icons";
import { LogoMark } from "@/components/ui/Logo";
import { PLATFORMS } from "@/lib/agent/schemas";

const STEP_MS = 1500;
const LAST = 7;
const labelColors = [
  "border-success/30 bg-success/10 text-success",
  "border-violet/40 bg-violet/15 text-[#c4b5fd]",
  "border-coral/40 bg-coral/10 text-coral",
];
// Decorative avatars: gradients, not real people.
const avatars = ["linear-gradient(140deg,#f9c9b6,#c26bd9)", "linear-gradient(140deg,#8b5cf6,#3b2a63)", "linear-gradient(140deg,#ff7a59,#f9c9b6)", "linear-gradient(140deg,#34d399,#0b0b0c)", "linear-gradient(140deg,#c26bd9,#ff7a59)"];

type DemoCampaign = { label: string; name: string };

function Bubble({ user, children }: { user?: boolean; children: ReactNode }) {
  return (
    <motion.p
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35 }}
      className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-[13px] leading-relaxed sm:text-sm ${user ? "self-end rounded-br-md bg-violet/90 text-white" : "self-start rounded-bl-md border border-line bg-surface-2"}`}
    >
      {children}
    </motion.p>
  );
}

/** Hero walk-through: a prompt in the chat, the plan filling in next to it, then the client's 👍. */
export function ChatPreviewDemo() {
  const t = useTranslations("chatDemo");
  const chips = t.raw("brandChips") as string[];
  const campaigns = t.raw("campaigns") as DemoCampaign[];
  const bolder = t.raw("bolder") as DemoCampaign;
  const tabs = t.raw("tabs") as string[];
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!inView || step >= LAST) return;
    const id = setTimeout(() => setStep((s) => (reduce ? LAST : s + 1)), reduce ? 0 : step === 0 ? 400 : STEP_MS);
    return () => clearTimeout(id);
  }, [inView, step, reduce]);

  const at = (n: number) => step >= n;
  const shown = at(6) ? [campaigns[0], bolder, campaigns[2]] : campaigns;
  const enter = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.4 } };

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-5xl text-left">
      <div aria-hidden className="absolute -inset-px -z-10 rounded-[28px] bg-[linear-gradient(140deg,rgb(139_92_246/0.5),transparent_35%,transparent_65%,rgb(255_122_89/0.4))]" />
      <div className="overflow-hidden rounded-[27px] border border-line bg-surface/95 shadow-[0_40px_120px_-40px_rgb(139_92_246/0.45)]">
        <div className="flex items-center gap-3 border-b border-line px-4 py-3">
          <div className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
            <span className="size-2.5 rounded-full bg-white/15" />
          </div>
          <span className="eyebrow ml-1 truncate">{t("label")}</span>
        </div>

        <div className="grid md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          {/* Chat */}
          <div className="flex min-h-[300px] flex-col border-b border-line md:min-h-[460px] md:border-r md:border-b-0">
            <p className="border-b border-line px-4 py-2.5 text-sm font-medium">{t("client")}</p>
            <div className="flex flex-1 flex-col justify-end gap-2.5 p-4" aria-live="polite">
              {at(1) ? <Bubble user>{t("user1")}</Bubble> : null}
              {at(2) ? <Bubble>{t("agent1")}</Bubble> : null}
              {at(5) ? <Bubble user>{t("user2")}</Bubble> : null}
              {at(6) ? <Bubble>{t("agent2")}</Bubble> : null}
              {at(7) ? (
                <motion.div {...enter} className="flex flex-col gap-2 self-start rounded-2xl border border-line-strong bg-bg/60 p-3 text-[13px]">
                  <p className="flex items-center gap-2">
                    <span className="eyebrow text-[10px]">{t("clientCard.title")}</span>
                    <span className="text-success">👍 2</span>
                    <span className="text-muted">💬 1</span>
                  </p>
                  <p className="text-muted">{t("clientCard.text")}</p>
                  <span className="self-start rounded-full bg-fg px-3 py-1 text-xs font-medium text-bg">{t("clientCard.button")}</span>
                </motion.div>
              ) : null}
            </div>
            <div className="m-3 mt-0 flex items-center justify-between gap-2 rounded-2xl border border-line-strong bg-bg/50 px-3 py-2 text-[13px] text-subtle">
              {t("placeholder")}
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-fg text-bg" aria-hidden>
                <ArrowRightIcon width={14} height={14} />
              </span>
            </div>
          </div>

          {/* Preview */}
          <div className="flex flex-col gap-4 p-4 sm:p-5">
            <div className="flex gap-1 overflow-hidden text-xs">
              {tabs.map((tab, i) => (
                <span key={tab} className={`shrink-0 rounded-full px-3 py-1.5 ${i === (at(7) ? 3 : 0) ? "bg-white/10 text-fg" : "text-muted"}`}>
                  {tab}
                </span>
              ))}
            </div>

            <AnimatePresence>
              {at(2) ? (
                <motion.div {...enter} className="flex flex-wrap items-center gap-1.5">
                  <span className="grid size-7 place-items-center rounded-lg bg-white/[0.06]">
                    <LogoMark size={16} />
                  </span>
                  {chips.map((c) => (
                    <span key={c} className="rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-xs sm:text-[13px]">
                      {c}
                    </span>
                  ))}
                </motion.div>
              ) : null}
            </AnimatePresence>

            <div className="grid gap-2.5 sm:grid-cols-3">
              {shown.map((c, i) =>
                at(3) ? (
                  <motion.div
                    key={c.name}
                    {...enter}
                    transition={{ duration: 0.4, delay: reduce ? 0 : i * 0.12 }}
                    className={`rounded-2xl border bg-bg/50 p-3.5 ${at(7) && i < 2 ? "border-success/40" : "border-line"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${labelColors[i % labelColors.length]}`}>{c.label}</span>
                      {at(6) && i === 1 ? <span className="text-[11px] text-subtle">{t("round2")}</span> : null}
                    </div>
                    <p className="mt-2.5 text-sm font-semibold leading-snug tracking-tight">{c.name}</p>
                    <div className="mt-2.5 flex items-center justify-between">
                      <span className="flex gap-1.5 text-muted">
                        {PLATFORMS.filter((_, j) => (j + i) % 2 === 0).map((p) => (
                          <PlatformIcon key={p} platform={p} size={12} />
                        ))}
                      </span>
                      {at(7) && i < 2 ? <span className="text-xs text-success">{t("clientLiked")}</span> : null}
                    </div>
                  </motion.div>
                ) : (
                  <div key={c.name} className="h-[104px] rounded-2xl border border-dashed border-line" aria-hidden />
                ),
              )}
            </div>

            <AnimatePresence>
              {at(4) ? (
                <motion.div {...enter} className="flex items-center gap-3 rounded-2xl border border-line bg-bg/50 p-3">
                  <div className="flex -space-x-2" aria-hidden>
                    {avatars.map((bg, i) => (
                      <span key={i} className="size-7 rounded-full border-2 border-surface" style={{ background: bg }} />
                    ))}
                  </div>
                  <p className="text-[13px]">{t("creators")}</p>
                </motion.div>
              ) : null}
            </AnimatePresence>

            <p className="mt-auto text-xs text-subtle">{t("example")}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
