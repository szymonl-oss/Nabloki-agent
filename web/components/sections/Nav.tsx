"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { Suspense, useEffect, useState } from "react";
import { Link, usePathname, useRouter } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buttonClass } from "@/components/ui/Button";
import { MenuIcon, XIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/Logo";

const sections = ["how", "features", "pricing", "faq"] as const;

const NAMES: Record<string, string> = { pl: "Polski", en: "English", de: "Deutsch", es: "Español", fr: "Français", it: "Italiano", pt: "Português", nl: "Nederlands" };

function LangLinks({ pathname }: { pathname: string }) {
  const t = useTranslations("nav");
  const current = useLocale();
  const router = useRouter();
  // Eight languages: a small menu instead of a row of buttons, so it fits on a phone.
  return (
    <label className="relative inline-flex items-center rounded-full border border-line font-mono text-xs">
      <span className="sr-only">{t("language")}</span>
      <select
        value={current}
        onChange={(e) => router.replace(pathname, { locale: e.target.value })}
        className="appearance-none rounded-full bg-transparent py-1 pr-6 pl-2.5 uppercase text-fg outline-none focus-visible:ring-2 focus-visible:ring-violet"
      >
        {routing.locales.map((locale) => (
          <option key={locale} value={locale} className="bg-bg normal-case text-fg">
            {locale.toUpperCase()} · {NAMES[locale] ?? locale}
          </option>
        ))}
      </select>
      <span aria-hidden className="pointer-events-none absolute right-2 text-subtle">
        ▾
      </span>
    </label>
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
