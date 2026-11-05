import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { Reveal } from "@/components/ui/Reveal";
import { WaitlistForm } from "./WaitlistForm";

export function Cta({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("cta");

  return (
    <section id="demo" className="relative px-4 py-24 sm:py-32">
      {/* Old links to #waitlist still land here. */}
      <span id="waitlist" aria-hidden className="absolute top-0" />
      <Reveal className="relative mx-auto max-w-5xl overflow-hidden rounded-[32px] border border-line bg-surface px-6 py-16 sm:px-14 sm:py-20">
        <div aria-hidden className="pointer-events-none absolute inset-0">
          <div className="absolute -left-20 -top-40 size-[480px] rounded-full bg-[radial-gradient(closest-side,rgb(139_92_246/0.4),transparent)]" />
          <div className="absolute -bottom-48 -right-20 size-[480px] rounded-full bg-[radial-gradient(closest-side,rgb(255_122_89/0.28),transparent)]" />
        </div>
        <div className="relative mx-auto flex max-w-2xl flex-col items-center text-center">
          <h2 className="display text-balance text-[clamp(36px,6vw,72px)]">{t("title")}</h2>
          <p className="mt-5 max-w-lg text-pretty text-lg text-muted">{t(openSignup ? "subtitleOpen" : "subtitle")}</p>
          {openSignup ? (
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link href="/register?kind=brand" className={buttonClass("primary", "h-12 px-6 text-base")}>
                {t("signupBrand")}
              </Link>
              <Link href="/register?kind=agency" className={buttonClass("secondary", "h-12 px-6 text-base")}>
                {t("signupAgency")}
              </Link>
            </div>
          ) : (
            <WaitlistForm />
          )}
        </div>
      </Reveal>
    </section>
  );
}
