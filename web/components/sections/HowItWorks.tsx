"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { ProductShot, screenSrc } from "@/components/ui/ProductShot";
import { SectionHeading } from "@/components/ui/SectionHeading";

type Step = { tag: string; title: string; body: string };

const STEP_MS = 6000;

/** "02 · Plan na żywo" → number and name, for the step buttons. */
const parts = (tag: string) => {
  const [n, ...rest] = tag.split("·");
  return { n: n.trim(), name: rest.join("·").trim() || tag };
};

/**
 * Four steps as tabs over one large real screenshot (public/screens/<version>/<locale>/step-N.webp).
 * They move on by themselves until the person picks one; on a phone they're a plain list.
 */
export function HowItWorks() {
  const t = useTranslations("how");
  const locale = useLocale();
  const steps = t.raw("steps") as Step[];
  const reduce = useReducedMotion();
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const shot = (i: number) => screenSrc(locale, `step-${i + 1}`);

  useEffect(() => {
    if (!auto || paused || reduce) return;
    const id = setTimeout(() => setActive((i) => (i + 1) % steps.length), STEP_MS);
    return () => clearTimeout(id);
  }, [active, auto, paused, reduce, steps.length]);

  const pick = (i: number) => {
    setActive(i);
    setAuto(false);
  };

  return (
    <section id="how" className="px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />

        {/* Phone: the steps one under the other. */}
        <ol className="mt-12 flex flex-col gap-12 md:hidden">
          {steps.map((step, i) => (
            <li key={step.tag} className="flex flex-col gap-3">
              <span className="eyebrow">{step.tag}</span>
              <h3 className="display text-[clamp(26px,7vw,34px)]">{step.title}</h3>
              <p className="text-pretty text-muted">{step.body}</p>
              <ProductShot src={shot(i)} alt={step.title} width={1600} height={1200} sizes="100vw" className="mt-2" />
            </li>
          ))}
        </ol>

        {/* Larger screens: tabs over one big screenshot. */}
        <div className="mt-14 hidden md:block" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
          <div role="tablist" aria-label={t("eyebrow")} className="grid grid-cols-4 gap-2">
            {steps.map((step, i) => {
              const { n, name } = parts(step.tag);
              const on = i === active;
              return (
                <button
                  key={step.tag}
                  type="button"
                  role="tab"
                  id={`how-tab-${i}`}
                  aria-selected={on}
                  aria-controls="how-panel"
                  onClick={() => pick(i)}
                  className={`group relative overflow-hidden rounded-2xl border px-5 py-4 text-left transition-colors ${on ? "border-line-strong bg-white/[0.05]" : "border-line hover:border-line-strong hover:bg-white/[0.02]"}`}
                >
                  <span className={`font-mono text-xs ${on ? "text-violet" : "text-subtle"}`}>{n}</span>
                  <span className={`mt-1 block font-medium ${on ? "text-fg" : "text-muted group-hover:text-fg"}`}>{name}</span>
                  {/* How long until the next step (only while it moves on by itself). */}
                  <span aria-hidden className="absolute inset-x-0 bottom-0 h-0.5 bg-white/5">
                    {on ? (
                      <motion.span
                        key={`${active}-${auto && !paused && !reduce}`}
                        className="block h-full bg-[image:var(--accent-gradient)]"
                        initial={{ width: auto && !reduce ? "0%" : "100%" }}
                        animate={{ width: "100%" }}
                        transition={{ duration: auto && !paused && !reduce ? STEP_MS / 1000 : 0, ease: "linear" }}
                      />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div id="how-panel" role="tabpanel" aria-labelledby={`how-tab-${active}`} className="mt-8 grid items-center gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
            <AnimatePresence mode="wait">
              <motion.div
                key={`text-${active}`}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.3 }}
                className="flex flex-col gap-4"
              >
                <h3 className="display text-[clamp(28px,3vw,40px)]">{steps[active].title}</h3>
                <p className="text-pretty text-lg text-muted">{steps[active].body}</p>
              </motion.div>
            </AnimatePresence>
            <AnimatePresence mode="wait">
              <motion.div
                key={`shot-${active}`}
                initial={{ opacity: 0, scale: 0.985 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.985 }}
                transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
              >
                <ProductShot src={shot(active)} alt={steps[active].title} width={1600} height={1200} sizes="(min-width: 1024px) 760px, 100vw" />
              </motion.div>
            </AnimatePresence>
          </div>
        </div>
      </div>
    </section>
  );
}
