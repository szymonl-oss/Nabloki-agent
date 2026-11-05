"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect } from "react";
import { setOffline, signInAgainUrl, useOffline } from "@/components/auth/useMe";

/**
 * One place for what every screen of the app needs from its requests to our API:
 * - 401 (the session expired or was removed elsewhere): sign in again and come back here;
 * - the server can't be reached: a quiet "reconnecting…" bar instead of empty screens.
 * Wraps window.fetch while the app is open; requests to other sites are left alone.
 */
export function SessionGuard() {
  const locale = useLocale();
  const t = useTranslations("app.session");
  const offline = useOffline();

  useEffect(() => {
    const original = window.fetch;
    let leaving = false;
    const ours = (input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const u = new URL(url, window.location.href);
      return u.origin === window.location.origin && u.pathname.startsWith("/api/") && !u.pathname.startsWith("/api/auth/");
    };
    window.fetch = async (input, init) => {
      if (!ours(input)) return original(input, init);
      try {
        const res = await original(input, init);
        setOffline(false);
        if (res.status === 401 && !leaving) {
          leaving = true;
          window.location.replace(signInAgainUrl(locale));
        }
        return res;
      } catch (err) {
        // Aborted on purpose (navigation, a newer request): not a connection problem.
        if (!(err instanceof DOMException && err.name === "AbortError")) setOffline(true);
        throw err;
      }
    };
    return () => {
      window.fetch = original;
    };
  }, [locale]);

  if (!offline) return null;
  return (
    <div role="status" className="sticky top-16 z-30 border-b border-coral/30 bg-coral/10 px-4 py-2 text-center text-sm text-coral print:hidden">
      {t("offline")}
    </div>
  );
}
