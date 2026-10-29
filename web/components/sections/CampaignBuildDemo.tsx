"use client";

import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { CheckIcon } from "@/components/ui/icons";
import { LogoMark } from "@/components/ui/Logo";
import { PLATFORMS } from "@/lib/agent/schemas";

const STAGE_MS = 1300;
const labelColors = [
  "border-success/30 bg-success/10 text-success",
  "border-violet/40 bg-violet/15 text-[#c4b5fd]",
  "border-coral/40 bg-coral/10 text-coral",
];
// Decorative avatars for the creators row: gradients, not real people.
const avatars = [
  "linear-gradient(140deg,#f9c9b6,#c26bd9)",
  "linear-gradient(140deg,#8b5cf6,#3b2a63)",
  "linear-gradient(140deg,#ff7a59,#f9c9b6)",
  "linear-gradient(140deg,#34d399,#0b0b0c)",
  "linear-gradient(140deg,#c26bd9,#ff7a59)",
  "linear-gradient(140deg,#f5f5f4,#8b5cf6)",
];

type DemoCampaign = { label: string; name: string };

/** Animated walk-through: URL → brand → campaigns → creators. */
export function CampaignBuildDemo() {
  const t = useTranslations("buildDemo");
  const stages = t.raw("stages") as string[];
  const chips = t.raw("brandChips") as string[];
  const campaigns = t.raw("campaigns") as DemoCampaign[];
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.3 });
  const reduce = useReducedMotion();
  const [stage, setStage] = useState(0);

  useEffect(() => {
    if (!inView || stage >= stages.length) return;
    const id = setTimeout(() => setStage((s) => (reduce ? stages.length : s + 1)), reduce ? 0 : stage === 0 ? 500 : STAGE_MS);
    return () => clearTimeout(id);
  }, [inView, stage, stages.length, reduce]);

  const done = stage >= stages.length;
  const show = (n: number) => stage >= n;
  const enter = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.45 } };

  return (
    <div ref={ref} className="relative mx-auto w-full max-w-4xl text-left">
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

        <div className="flex min-h-[440px] flex-col gap-5 p-4 sm:p-6">
          {/* URL + progress */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 rounded-xl border border-line bg-bg/60 px-3 py-2 font-mono text-sm">
              <span className="text-subtle">https://</span>
              <span>{t("url")}</span>
            </div>
            <ol className="flex flex-wrap gap-1.5" aria-live="polite">
              {stages.map((s, i) => (
                <li
                  key={s}
                  className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors duration-500 ${
                    stage > i ? "border-success/30 bg-success/10 text-success" : stage === i ? "border-violet/40 text-fg" : "border-line text-subtle"
                  }`}
                >
                  {stage > i ? <CheckIcon width={12} height={12} /> : stage === i ? <span className="size-1.5 animate-pulse rounded-full bg-violet" /> : null}
                  {s}
                </li>
              ))}
            </ol>
          </div>

          {/* Brand */}
          <AnimatePresence>
            {show(2) ? (
              <motion.div {...enter} className="flex flex-wrap items-center gap-2">
                <span className="grid size-8 place-items-center rounded-lg bg-white/[0.06]">
                  <LogoMark size={18} />
                </span>
                {chips.map((c) => (
                  <span key={c} className="rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-sm">
                    {c}
                  </span>
                ))}
              </motion.div>
            ) : null}
          </AnimatePresence>

          {/* Campaigns */}
          <div className="grid gap-3 sm:grid-cols-3">
            {campaigns.map((c, i) =>
              show(3) ? (
                <motion.div
                  key={c.name}
                  {...enter}
                  transition={{ duration: 0.45, delay: reduce ? 0 : i * 0.15 }}
                  className="rounded-2xl border border-line bg-bg/50 p-4"
                >
                  <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${labelColors[i % labelColors.length]}`}>{c.label}</span>
                  <p className="mt-3 text-[15px] font-semibold leading-snug tracking-tight">{c.name}</p>
                  <div className="mt-3 flex gap-1.5 text-muted">
                    {PLATFORMS.filter((_, j) => (j + i) % 2 === 0 || j === i).map((p) => (
                      <PlatformIcon key={p} platform={p} size={13} />
                    ))}
                  </div>
                </motion.div>
              ) : (
                <div key={c.name} className="h-[118px] rounded-2xl border border-dashed border-line" aria-hidden />
              ),
            )}
          </div>

          {/* Creators */}
          <AnimatePresence>
            {done ? (
              <motion.div {...enter} className="flex flex-col gap-3 rounded-2xl border border-line bg-bg/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <div className="flex -space-x-2" aria-hidden>
                    {avatars.map((bg, i) => (
                      <span key={i} className="size-8 rounded-full border-2 border-surface" style={{ background: bg }} />
                    ))}
                  </div>
                  <p className="text-sm">{t("creators")}</p>
                </div>
                <div className="flex gap-2 text-muted">
                  {PLATFORMS.map((p) => (
                    <PlatformIcon key={p} platform={p} size={16} />
                  ))}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>

          <p className="mt-auto text-xs text-subtle">{t("example")}</p>
        </div>
      </div>
    </div>
  );
}
