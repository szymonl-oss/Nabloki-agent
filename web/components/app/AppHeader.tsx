"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";
import { LangSwitch } from "@/components/sections/Nav";

export function AppHeader() {
  const t = useTranslations("app");
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/80 px-4 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/" aria-label={t("backToSite")}>
            <Logo />
          </Link>
          <span className="hidden text-sm text-subtle sm:inline">/ {t("title")}</span>
        </div>
        <div className="flex items-center gap-3">
          <Link href="/app" className="hidden text-sm text-muted transition-colors hover:text-fg sm:inline">
            {t("newRun")}
          </Link>
          <LangSwitch />
        </div>
      </div>
    </header>
  );
}
