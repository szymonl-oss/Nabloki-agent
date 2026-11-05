"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { buttonClass } from "@/components/ui/Button";
import { MenuIcon, XIcon } from "@/components/ui/icons";
import { Logo } from "@/components/ui/Logo";
import { useSignedIn } from "@/components/auth/SignedIn";

// No prices on the site: the last link leads to the call request.
const sections = ["how", "features", "faq", "demo"] as const;

const NAMES: Record<string, string> = { pl: "Polski", en: "English", de: "Deutsch", es: "Español", fr: "Français", it: "Italiano", pt: "Português", nl: "Nederlands" };

/** The same page in another language: path, ?tab=…, opened item and #anchor all stay. */
function sameIn(next: string) {
  const { pathname, search, hash } = window.location;
  const rest = pathname.replace(new RegExp(`^/(${routing.locales.join("|")})(?=/|$)`), "");
  return `/${next}${rest || ""}${search}${hash}`;
}

function LangLinks() {
  const t = useTranslations("nav");
  const current = useLocale();
  const router = useRouter();
  // A small menu instead of a row of buttons, so more languages fit on a phone later.
  return (
    // Closed it shows just "PL ▾"; the list shows the full names.
    <label className="relative inline-flex h-8 items-center rounded-full border border-line text-sm text-muted transition-colors hover:border-line-strong hover:text-fg">
      <span className="sr-only">{t("language")}</span>
      <span aria-hidden className="pointer-events-none pl-3 pr-1 font-medium">
        {current.toUpperCase()}
      </span>
      <svg aria-hidden viewBox="0 0 12 12" width={10} height={10} className="pointer-events-none mr-2.5 text-subtle" fill="none" stroke="currentColor" strokeWidth={1.6}>
        <path d="M3 4.5 6 7.5 9 4.5" />
      </svg>
      <select
        value={current}
        onChange={(e) => router.replace(sameIn(e.target.value))}
        className="absolute inset-0 cursor-pointer appearance-none rounded-full bg-transparent text-transparent outline-none focus-visible:ring-2 focus-visible:ring-violet"
      >
        {routing.locales.map((locale) => (
          <option key={locale} value={locale} className="bg-bg text-fg">
            {NAMES[locale] ?? locale}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Switches language and stays on the current page. */
export function LangSwitch() {
  return <LangLinks />;
}

export function Nav({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("nav");
  const locale = useLocale();
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);
  const signedIn = useSignedIn();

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
          {/* Signed in: one way back to the work instead of "Sign in" and "Book a call". */}
          {signedIn ? (
            <Link href="/app" className={buttonClass("primary", "h-10 px-4 text-sm max-sm:!hidden")}>
              {t("openApp")}
            </Link>
          ) : (
            <>
              <Link href="/login" className="hidden px-2 text-sm text-muted transition-colors hover:text-fg sm:inline">
                {t("login")}
              </Link>
              <a href={openSignup ? `/${locale}/register` : "#demo"} className={buttonClass("primary", "h-10 px-4 text-sm max-sm:!hidden")}>
                {t(openSignup ? "ctaOpen" : "cta")}
              </a>
            </>
          )}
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
              {signedIn ? (
                <Link href="/app" onClick={() => setOpen(false)} className={buttonClass("primary", "h-10 px-4 text-sm")}>
                  {t("openApp")}
                </Link>
              ) : (
                <>
                  <Link href="/login" onClick={() => setOpen(false)} className="text-sm text-muted hover:text-fg">
                    {t("login")}
                  </Link>
                  <a href={openSignup ? `/${locale}/register` : "#demo"} onClick={() => setOpen(false)} className={buttonClass("primary", "h-10 px-4 text-sm")}>
                    {t(openSignup ? "ctaOpen" : "cta")}
                  </a>
                </>
              )}
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </header>
  );
}
