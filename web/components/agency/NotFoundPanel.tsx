"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";

/**
 * The same "not here" for a missing campaign, client or creator (deleted, or a wrong link),
 * always with the way back to the list it belongs to. With `retry`, a failed load instead.
 */
export function NotFoundPanel({ text, back, retry }: { text: string; back: { href: string; label: string }; retry?: () => void }) {
  const t = useTranslations("errors");
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center gap-3 px-4 py-28 text-center">
      <p className="eyebrow">{retry ? t("errorCode") : "404"}</p>
      <p className="text-lg text-fg">{retry ? t("loadFailed") : text}</p>
      <div className="mt-4 flex flex-wrap justify-center gap-3">
        {retry ? (
          <button type="button" onClick={retry} className={buttonClass("primary")}>
            {t("retry")}
          </button>
        ) : null}
        <Link href={back.href} className={buttonClass(retry ? "secondary" : "primary")}>
          {back.label}
        </Link>
      </div>
    </div>
  );
}
