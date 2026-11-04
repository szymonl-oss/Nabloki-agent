"use client";

import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useState, type ComponentType, type SVGProps } from "react";
import { BrainIcon, DocIcon, InboxIcon, QuoteIcon, ShieldIcon, SlidersIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { TiltCard } from "@/components/ui/TiltCard";

type Item = { title: string; body: string; levels?: string[] };

const icons: ComponentType<SVGProps<SVGSVGElement>>[] = [
  SlidersIcon,
  QuoteIcon,
  ShieldIcon,
  InboxIcon,
  BrainIcon,
  DocIcon,
];

// Bento layout: autonomy is wide, the Monday report spans the full row.
const spans = ["md:col-span-2", "", "", "", "", "lg:col-span-3"];

function AutonomyLevels({ levels }: { levels: string[] }) {
  const reduce = useReducedMotion();
  const [active, setActive] = useState(1);

  useEffect(() => {
    if (reduce) return;
    const id = setInterval(() => setActive((i) => (i + 1) % levels.length), 2200);
    return () => clearInterval(id);
  }, [reduce, levels.length]);

  return (
    <div className="mt-8 flex w-full max-w-md rounded-full border border-line bg-bg/60 p-1" aria-hidden>
      {levels.map((level, i) => (
        <span key={level} className="relative flex-1 py-2 text-center text-sm">
          {active === i ? (
            <motion.span
              layoutId="autonomy-pill"
              className="absolute inset-0 rounded-full bg-[image:var(--accent-gradient)]"
              transition={{ type: "spring", stiffness: 300, damping: 30 }}
            />
          ) : null}
          <span className={`relative ${active === i ? "font-medium text-white" : "text-muted"}`}>{level}</span>
        </span>
      ))}
    </div>
  );
}

export function Features() {
  const t = useTranslations("features");
  const items = t.raw("items") as Item[];
  const digest = t.raw("digestSample") as string[];

  return (
    <section id="features" className="px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />

        <div className="mt-14 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((item, i) => {
            const Icon = icons[i];
            const isReport = i === items.length - 1;
            return (
              <Reveal key={item.title} delay={0.05 * i} className={`${spans[i]} ${isReport ? "md:col-span-2" : ""}`}>
                <TiltCard className={`h-full p-7 ${isReport ? "grid gap-8 lg:grid-cols-[1fr_1.4fr]" : ""}`}>
                  <div>
                    <span className="grid size-10 place-items-center rounded-xl border border-line bg-white/[0.04] text-fg">
                      <Icon />
                    </span>
                    <h3 className="mt-6 text-xl font-semibold tracking-[-0.01em]">{item.title}</h3>
                    <p className="mt-2 text-pretty text-muted">{item.body}</p>
                    {item.levels ? <AutonomyLevels levels={item.levels} /> : null}
                  </div>

                  {isReport ? (
                    <div className="rounded-2xl border border-line bg-bg/60 p-5">
                      <p className="eyebrow">{t("digestLabel")}</p>
                      <ol className="mt-4 flex flex-col gap-2.5 text-[15px]">
                        {digest.map((line, n) => (
                          <li key={n} className="flex gap-3">
                            <span className="font-mono text-subtle">{n + 1}.</span>
                            <span>{line}</span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ) : null}
                </TiltCard>
              </Reveal>
            );
          })}
        </div>
      </div>
    </section>
  );
}
