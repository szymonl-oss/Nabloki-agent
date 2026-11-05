import { useLocale, useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { ArrowRightIcon } from "@/components/ui/icons";
import { IfSignedIn } from "@/components/auth/SignedIn";
import { PhoneShot } from "@/components/ui/PhoneShot";
import { ProductShot, screenSrc } from "@/components/ui/ProductShot";
import { Reveal } from "@/components/ui/Reveal";

export function Hero({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("hero");
  const locale = useLocale();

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
          <h1 className="display mt-7 max-w-5xl text-balance text-[clamp(42px,7vw,96px)]">
            {t("titleA")} <span className="text-gradient">{t("titleB")}</span>
          </h1>
        </Reveal>

        <Reveal delay={0.12}>
          <p className="mx-auto mt-7 max-w-2xl text-pretty text-lg text-muted sm:text-xl">{t("subtitle")}</p>
        </Reveal>

        <Reveal delay={0.18} className="mt-10 flex flex-col items-center gap-3 sm:flex-row">
          {openSignup ? (
            <Link href="/register" className={buttonClass("primary", "h-12 px-6 text-base")}>
              {t("ctaOpen")}
              <ArrowRightIcon />
            </Link>
          ) : (
            <a href="#demo" className={buttonClass("primary", "h-12 px-6 text-base")}>
              {t("ctaPrimary")}
              <ArrowRightIcon />
            </a>
          )}
          <a href="#how" className={buttonClass("secondary", "h-12 px-6 text-base")}>
            {t("ctaSecondary")}
          </a>
        </Reveal>
        <Reveal delay={0.22}>
          <p className="mt-5 text-sm text-subtle">
            <IfSignedIn
              yes={
                <Link href="/app" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
                  {t("openApp")} →
                </Link>
              }
              no={
                <>
                  {t(openSignup ? "noteOpen" : "note")}{" "}
                  <Link href="/login" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
                    {t("login")}
                  </Link>
                </>
              }
            />
          </p>
        </Reveal>

        <Reveal delay={0.3} className="mt-16 w-full sm:mt-20">
          {/* The real app: conversations with creators and the decisions waiting for a person. */}
          <div className="relative">
            <ProductShot src={screenSrc(locale, "hero")} alt={t("shotAlt")} width={2400} height={1500} priority />
            {/* Decisions also come to the phone: the notification over the real Today screen. */}
            <PhoneShot src={screenSrc(locale, "phone")} push={t.raw("push")} className="absolute -bottom-14 -right-8 hidden rotate-[3deg] lg:block xl:-right-16" />
          </div>
        </Reveal>
      </div>
    </section>
  );
}
