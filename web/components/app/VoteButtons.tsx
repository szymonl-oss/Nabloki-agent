"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Vote } from "@/lib/agent/schemas";

function Thumb({ down = false }: { down?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={down ? "rotate-180" : ""}>
      <path d="M7 10v11H4V10h3zM7 10l4-7a2 2 0 012.6 2.4L12.5 10H19a2 2 0 012 2.3l-1.2 7A2 2 0 0117.8 21H7" />
    </svg>
  );
}

export function VoteButtons({
  vote,
  reason,
  onVote,
  disabled,
  size = "md",
}: {
  vote: Vote;
  reason: string | null;
  onVote: (vote: Vote, reason: string | null) => void;
  disabled?: boolean;
  size?: "sm" | "md";
}) {
  const t = useTranslations("app.vote");
  const [draft, setDraft] = useState(reason ?? "");
  const [saved, setSaved] = useState(false);
  const pad = size === "sm" ? "h-10 px-3 text-sm sm:h-8 sm:px-2.5 sm:text-xs" : "h-10 px-3.5 text-sm sm:h-9 sm:px-3";

  const button = (value: "up" | "down") => {
    const on = vote === value;
    const color =
      value === "up"
        ? on
          ? "border-success/50 bg-success/15 text-success"
          : "border-line-strong text-muted hover:text-fg"
        : on
          ? "border-coral/50 bg-coral/15 text-coral"
          : "border-line-strong text-muted hover:text-fg";
    return (
      <button
        type="button"
        disabled={disabled}
        aria-pressed={on}
        onClick={() => onVote(on ? null : value, on ? null : draft || null)}
        className={`inline-flex items-center gap-1.5 rounded-full border transition-colors disabled:opacity-50 ${pad} ${color}`}
      >
        <Thumb down={value === "down"} />
        {t(value)}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap gap-2">
        {button("up")}
        {button("down")}
      </div>
      {vote === "down" ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            onVote("down", draft.trim() || null);
            setSaved(true);
          }}
        >
          <input
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setSaved(false);
            }}
            maxLength={500}
            placeholder={t("reasonPlaceholder")}
            aria-label={t("reasonPlaceholder")}
            className="h-9 min-w-0 flex-1 rounded-full border border-line-strong bg-bg/60 px-3 text-sm text-fg placeholder:text-subtle outline-none focus:border-violet"
          />
          <button type="submit" className="h-9 shrink-0 rounded-full border border-line-strong px-3 text-sm text-fg hover:bg-white/5">
            {saved ? t("saved") : t("save")}
          </button>
        </form>
      ) : null}
    </div>
  );
}
