"use client";

import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Link } from "@/i18n/navigation";
import { CONTACT_EMAIL } from "@/lib/contact";
import { buttonClass } from "./Button";
import { ErrorScreen } from "./ErrorScreen";

/** "Something went wrong" for error.tsx: try again, go on, or tell us (the error is reported either way). */
export function ErrorBoundaryView({ error, reset, inApp }: { error: Error & { digest?: string }; reset: () => void; inApp: boolean }) {
  const t = useTranslations("errors");
  useEffect(() => {
    fetch("/api/client-errors", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: error.message, digest: error.digest ?? null, path: window.location.pathname }),
    }).catch(() => {});
  }, [error]);
  // The page address and the error id go into the email, filled in when it's clicked (no window on the server).
  const mail = (e: React.MouseEvent<HTMLAnchorElement>) => {
    e.currentTarget.href = `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent(t("mailSubject"))}&body=${encodeURIComponent(`${window.location.href}\n${error.digest ?? ""}`)}`;
  };
  return (
    <ErrorScreen
      code={t("errorCode")}
      title={t("errorTitle")}
      text={t("errorText")}
      framed={!inApp}
      actions={
        <>
          <button type="button" onClick={reset} className={buttonClass("primary")}>
            {t("retry")}
          </button>
          <Link href={inApp ? "/app" : "/"} className={buttonClass("secondary")}>
            {t(inApp ? "toApp" : "toHome")}
          </Link>
          <a href={`mailto:${CONTACT_EMAIL}`} onClick={mail} className="px-2 text-sm text-muted underline underline-offset-4 hover:text-fg">
            {t("report")}
          </a>
        </>
      }
    />
  );
}
