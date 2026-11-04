"use client";

import { AnimatePresence, motion, useInView } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { SectionHeading } from "@/components/ui/SectionHeading";

type Step = { tag: string; title: string; body: string; mock: string[] };

function StepMock({ step, index, total }: { step: Step; index: number; total: number }) {
  return (
    <div className="card relative overflow-hidden p-6 sm:p-8">
      <div aria-hidden className="absolute -right-24 -top-24 size-64 rounded-full bg-[radial-gradient(closest-side,rgb(139_92_246/0.35),transparent)]" />
      <div className="flex gap-1.5" aria-hidden>
        {Array.from({ length: total }).map((_, i) => (
          <span
            key={i}
            className={`h-1 flex-1 rounded-full transition-colors duration-500 ${
              i <= index ? "bg-[image:var(--accent-gradient)]" : "bg-white/10"
            }`}
          />
        ))}
      </div>
      <p className="eyebrow mt-6">{step.tag}</p>
      <ul className="mt-5 flex flex-col gap-3">
        {step.mock.map((line, i) => (
          <motion.li
            key={line}
            initial={{ opacity: 0, x: -8 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: 0.08 * i, duration: 0.4 }}
            className="flex items-center justify-between gap-4 rounded-xl border border-line bg-bg/60 px-4 py-3.5 font-mono text-sm"
          >
            <span className="text-fg">{line}</span>
            <span className="size-2 shrink-0 rounded-full bg-success shadow-[0_0_8px] shadow-success" />
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

function StepText({
  step,
  index,
  total,
  onActive,
}: {
  step: Step;
  index: number;
  total: number;
  onActive: (i: number) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-40% 0px -40% 0px" });

  useEffect(() => {
    if (inView) onActive(index);
  }, [inView, index, onActive]);

  return (
    <div ref={ref} className="flex flex-col justify-center gap-4 lg:min-h-[44vh]">
      <span className="eyebrow">{step.tag}</span>
      <h3 className="display text-balance text-[clamp(28px,3.6vw,44px)]">{step.title}</h3>
      <p className="max-w-md text-pretty text-lg text-muted">{step.body}</p>
      <div className="mt-4 lg:hidden">
        <StepMock step={step} index={index} total={total} />
      </div>
    </div>
  );
}

export function HowItWorks() {
  const t = useTranslations("how");
  const steps = t.raw("steps") as Step[];
  const [active, setActive] = useState(0);

  return (
    <section id="how" className="px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} subtitle={t("subtitle")} />

        <div className="mt-16 grid gap-16 lg:mt-8 lg:grid-cols-2 lg:gap-20">
          <div className="flex flex-col gap-20 lg:gap-0">
            {steps.map((step, i) => (
              <StepText key={step.tag} step={step} index={i} total={steps.length} onActive={setActive} />
            ))}
          </div>

          <div className="hidden lg:block">
            <div className="sticky top-[calc(50vh-170px)]">
              <AnimatePresence mode="wait">
                <motion.div
                  key={active}
                  initial={{ opacity: 0, y: 16, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -16, scale: 0.98 }}
                  transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
                >
                  <StepMock step={steps[active]} index={active} total={steps.length} />
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
