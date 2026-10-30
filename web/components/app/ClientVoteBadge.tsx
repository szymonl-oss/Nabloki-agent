"use client";

import { useLocale, useTranslations } from "next-intl";
import type { ClientFeedback } from "@/lib/agent/schemas";

/** What the agency's client said on the share page, next to the agency's own vote. */
export function ClientVoteBadge({ feedback }: { feedback?: ClientFeedback | null }) {
  const t = useTranslations("agency.clientTab");
  const [open, close] = useLocale() === "pl" ? ["„", "”"] : ["“", "”"];
  if (!feedback || (!feedback.vote && !feedback.comment)) return null;
  const mark = feedback.vote === "up" ? "👍" : feedback.vote === "down" ? "👎" : "💬";
  const tone = feedback.vote === "up" ? "border-success/40 text-success" : feedback.vote === "down" ? "border-coral/40 text-coral" : "border-line-strong text-muted";
  return (
    <p className={`inline-flex max-w-full items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs ${tone}`} title={feedback.comment ?? undefined}>
      <span className="shrink-0">
        {t("badge")}: {mark}
      </span>
      {feedback.comment ? <span className="truncate text-muted">
          {open}
          {feedback.comment}
          {close}
        </span> : null}
    </p>
  );
}
