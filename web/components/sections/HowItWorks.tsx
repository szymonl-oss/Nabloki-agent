"use client";

import { AnimatePresence, motion, useInView } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import { ProductShot } from "@/components/ui/ProductShot";
import { SectionHeading } from "@/components/ui/SectionHeading";

type Step = { tag: string; title: string; body: string; mock: string[] };

/** The real screen for this step (public/screens/<locale>/step-N.webp), under a progress bar. */
function StepMock({ step, index, total }: { step: Step; index: number; total: number }) {
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-4">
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
      <ProductShot src={`/screens/${locale}/step-${index + 1}.webp`} alt={step.title} width={1600} height={1200} sizes="(min-width: 1024px) 560px, 100vw" />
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
