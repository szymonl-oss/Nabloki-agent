import { useTranslations } from "next-intl";
import { Suspense } from "react";
import { StartForm } from "@/components/app/StartForm";
import { Reveal } from "@/components/ui/Reveal";
import { CampaignBuildDemo } from "./CampaignBuildDemo";

export function Hero() {
  const t = useTranslations("hero");

  return (
    <section id="top" className="relative overflow-hidden px-4 pt-36 pb-20 sm:pt-44">
      {/* Glows */}
      <div aria-hidden className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute left-1/2 top-[-10%] h-[620px] w-[min(1100px,140vw)] -translate-x-1/2 rounded-full bg-[radial-gradient(closest-side,rgb(139_92_246/0.35),transparent)] blur-2xl" />
        <div className="absolute left-1/2 top-[22%] h-[420px] w-[min(520px,90vw)] translate-x-[15%] rounded-full bg-[radial-gradient(closest-side,rgb(255_122_89/0.16),transparent)] blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(to_right,rgb(255_255_255/0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgb(255_255_255/0.04)_1px,transparent_1px)] bg-[size:72px_72px] [mask-image:radial-gradient(ellipse_at_top,black_20%,transparent_70%)]" />
      </div>

      <div className="mx-auto flex max-w-6xl flex-col items-center text-center">
        <Reveal>
          <span className="inline-flex items-center gap-2 rounded-full border border-line bg-white/[0.03] px-3 py-1.5 text-xs text-muted">
            <span className="size-1.5 rounded-full bg-success shadow-[0_0_10px] shadow-success" />
            {t("badge")}
          </span>
        </Reveal>

        <Reveal delay={0.05}>
          <h1 className="display mt-7 max-w-5xl text-balance text-[clamp(44px,7.6vw,104px)]">
            {t("titleA")} <span className="text-gradient">{t("titleB")}</span>
          </h1>
        </Reveal>

        <Reveal delay={0.12}>
          <p className="mx-auto mt-7 max-w-2xl text-pretty text-lg text-muted sm:text-xl">{t("subtitle")}</p>
        </Reveal>

        <Reveal delay={0.18} className="mt-10 w-full max-w-2xl text-left">
          <Suspense>
            <StartForm variant="hero" />
          </Suspense>
        </Reveal>
        <Reveal delay={0.22}>
          <p className="text-sm text-subtle">
            {t("note")}{" "}
            <a href="#how" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
              {t("ctaSecondary")}
            </a>
          </p>
        </Reveal>

        <Reveal delay={0.3} className="mt-16 w-full sm:mt-20">
          <CampaignBuildDemo />
        </Reveal>
      </div>
    </section>
  );
}
