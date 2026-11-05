"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { useSignedIn } from "@/components/auth/SignedIn";
import { buttonClass } from "@/components/ui/Button";
import { ErrorScreen } from "@/components/ui/ErrorScreen";

/** A page that doesn't exist: back to the app for a signed-in person, else to the home page. */
export default function NotFound() {
  const t = useTranslations("errors");
  const signedIn = useSignedIn();
  return (
    <ErrorScreen
      code="404"
      title={t("notFoundTitle")}
      text={t("notFoundText")}
      actions={
        <>
          {signedIn ? (
            <Link href="/app" className={buttonClass("primary")}>
              {t("toApp")}
            </Link>
          ) : null}
          <Link href="/" className={buttonClass(signedIn ? "secondary" : "primary")}>
            {t("toHome")}
          </Link>
        </>
      }
    />
  );
}
