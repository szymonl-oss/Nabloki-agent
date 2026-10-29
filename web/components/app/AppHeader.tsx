"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";
import { LangSwitch } from "@/components/sections/Nav";
import { useMe } from "@/components/auth/useMe";

export function AppHeader() {
  const t = useTranslations("app");
  const ta = useTranslations("auth.account");
  const locale = useLocale();
  const me = useMe();

  // Session expired or cookie removed: back to sign-in.
  useEffect(() => {
    if (me === null) window.location.replace(`/${locale}/login?next=${encodeURIComponent(window.location.pathname)}`);
  }, [me, locale]);

  async function logout() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.replace(`/${locale}/login`);
  }

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-bg/80 px-4 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Link href="/" aria-label={t("backToSite")}>
            <Logo />
          </Link>
          <Link href="/app" className="hidden text-sm text-subtle hover:text-fg sm:inline">
            / {t("title")}
          </Link>
        </div>
        <div className="flex items-center gap-3">
          {me?.role === "admin" ? (
            <Link href="/app/admin" className="hidden text-sm text-muted transition-colors hover:text-fg sm:inline">
              {ta("admin")}
            </Link>
          ) : null}
          <Link href="/app" className="hidden text-sm text-muted transition-colors hover:text-fg sm:inline">
            {t("newRun")}
          </Link>
          <LangSwitch />
          {me ? (
            <button
              type="button"
              onClick={logout}
              title={ta("signedInAs", { email: me.email })}
              className="rounded-full border border-line px-3 py-1.5 text-sm text-muted transition-colors hover:text-fg"
            >
              {ta("logout")}
            </button>
          ) : null}
        </div>
      </div>
    </header>
  );
}
