"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buttonClass } from "@/components/ui/Button";
import { MenuIcon, XIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/Logo";

const sections = ["how", "features", "pricing", "faq"] as const;

function LangLinks({ pathname }: { pathname: string }) {
  const t = useTranslations("nav");
  const current = useLocale();

  return (
    <div
      role="group"
      aria-label={t("language")}
      className="flex rounded-full border border-line p-0.5 font-mono text-xs"
    >
      {routing.locales.map((locale) => (
        <Link
          key={locale}
          href={pathname}
          locale={locale}
          aria-current={locale === current ? "true" : undefined}
          className={`rounded-full px-2.5 py-1 uppercase transition-colors ${
            locale === current ? "bg-white/10 text-fg" : "text-subtle hover:text-fg"
          }`}
        >
          {locale}
        </Link>
      ))}
    </div>
  );
}

function CurrentPathLangLinks() {
  return <LangLinks pathname={usePathname()} />;
}

/** Switches language and stays on the current page. */
export function LangSwitch() {
  // The path is only known at request time on dynamic pages, so it streams in.
  return (
    <Suspense fallback={<LangLinks pathname="/" />}>
      <CurrentPathLangLinks />
    </Suspense>
  );
}

export function Nav({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-4 pt-3">
      <nav
        className={`mx-auto flex h-14 max-w-6xl items-center justify-between rounded-full pl-5 pr-2 transition-all duration-300 ${
          scrolled || open
            ? "border border-line bg-bg/70 backdrop-blur-xl"
            : "border border-transparent"
        }`}
      >
        <a href="#top" aria-label="Nabloki">
          <Logo />
        </a>

        <ul className="hidden items-center gap-7 text-sm text-muted md:flex">
          {sections.map((id) => (
            <li key={id}>
              <a href={`#${id}`} className="transition-colors hover:text-fg">
                {t(id)}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          <div className="hidden sm:block">
            <LangSwitch />
          </div>
          <Link href="/login" className="hidden px-2 text-sm text-muted transition-colors hover:text-fg sm:inline">
            {t("login")}
          </Link>
          <a href={openSignup ? `/${locale}/register` : "#waitlist"} className={buttonClass("primary", "h-10 px-4 text-sm max-sm:!hidden")}>
            {t(openSignup ? "ctaOpen" : "cta")}
          </a>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            aria-controls="mobile-menu"
            aria-label={open ? t("close") : t("menu")}
            className="grid size-10 place-items-center rounded-full text-fg hover:bg-white/5 md:hidden"
          >
            {open ? <XIcon /> : <MenuIcon />}
          </button>
        </div>
      </nav>

      <AnimatePresence>
        {open ? (
          <motion.div
            id="mobile-menu"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="mx-auto mt-2 max-w-6xl rounded-3xl border border-line bg-bg/90 p-4 backdrop-blur-xl md:hidden"
          >
            <ul className="flex flex-col">
              {sections.map((id) => (
                <li key={id}>
                  <a
                    href={`#${id}`}
                    onClick={() => setOpen(false)}
                    className="block rounded-xl px-3 py-3 text-lg text-fg hover:bg-white/5"
                  >
                    {t(id)}
                  </a>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-4">
              <LangSwitch />
              <Link href="/login" onClick={() => setOpen(false)} className="text-sm text-muted hover:text-fg">
                {t("login")}
              </Link>
              <a href={openSignup ? `/${locale}/register` : "#waitlist"} onClick={() => setOpen(false)} className={buttonClass("primary", "h-10 px-4 text-sm")}>
                {t(openSignup ? "ctaOpen" : "cta")}
              </a>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
