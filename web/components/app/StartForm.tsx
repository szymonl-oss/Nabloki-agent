"use client";

import { AnimatePresence, motion } from "motion/react";
import { useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { ArrowRightIcon, PlusIcon } from "@/components/ui/icons";

const fieldClass =
  "w-full rounded-2xl border border-line-strong bg-bg/70 px-4 text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

type ErrorCode = "invalid_url" | "rate_limited" | "unauthorized" | "generic";

/** `hero` is the compact version on the landing page: no autofocus, no brief field. */
export function StartForm({ variant = "app" }: { variant?: "app" | "hero" }) {
  const t = useTranslations("app.start");
  const locale = useLocale();
  const router = useRouter();
  const params = useSearchParams();
  const [url, setUrl] = useState(params.get("url") ?? "");
  const [brief, setBrief] = useState("");
  const [showBrief, setShowBrief] = useState(false);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (url.trim().length < 3) {
      setError("invalid_url");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, brief, locale }),
      });
      const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (res.ok && data.id) {
        router.push(`/app/${data.id}`);
        return;
      }
      if (res.status === 401) {
        // Not signed in: sign in first, then come back with the link filled in.
        router.push(`/login?next=${encodeURIComponent(`/${locale}/app?url=${encodeURIComponent(url)}`)}`);
        return;
      }
      setError((["invalid_url", "rate_limited"] as string[]).includes(data.error ?? "") ? (data.error as ErrorCode) : "generic");
    } catch {
      setError("generic");
    }
    setSubmitting(false);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="w-full">
      <label htmlFor="brand-url" className="sr-only">
        {t("urlLabel")}
      </label>
      <div className="flex flex-col gap-3 rounded-[28px] border border-line-strong bg-surface p-2 shadow-[0_30px_90px_-30px_rgb(139_92_246/0.55)] sm:flex-row">
        <input
          id="brand-url"
          name="url"
          type="text"
          inputMode="url"
          autoComplete="url"
          autoFocus={variant === "app"}
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder={t("urlPlaceholder")}
          aria-invalid={error === "invalid_url"}
          aria-describedby={error ? "start-error" : undefined}
          className="h-14 min-w-0 flex-1 rounded-[20px] bg-transparent px-4 text-lg text-fg placeholder:text-subtle outline-none focus-visible:ring-2 focus-visible:ring-violet/50"
        />
        <button type="submit" disabled={submitting} className={buttonClass("primary", "h-14 px-6 text-base disabled:opacity-60")}>
          {submitting ? t("submitting") : t("submit")}
          {!submitting ? <ArrowRightIcon /> : null}
        </button>
      </div>

      <div className={`mt-4 flex flex-col gap-3 ${variant === "hero" ? "items-center" : "items-start"}`}>
        {variant === "app" ? (
          <button
            type="button"
            onClick={() => setShowBrief((v) => !v)}
            aria-expanded={showBrief}
            className="inline-flex items-center gap-2 text-sm text-muted transition-colors hover:text-fg"
          >
            <PlusIcon width={16} height={16} className={`transition-transform ${showBrief ? "rotate-45" : ""}`} />
            {t("briefToggle")}
          </button>
        ) : null}
        <AnimatePresence initial={false}>
          {showBrief ? (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="w-full overflow-hidden"
            >
              <label className="sr-only" htmlFor="brand-brief">
                {t("briefLabel")}
              </label>
              <textarea
                id="brand-brief"
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                rows={4}
                maxLength={4000}
                placeholder={t("briefPlaceholder")}
                className={`${fieldClass} py-3`}
              />
            </motion.div>
          ) : null}
        </AnimatePresence>

        <p id="start-error" role="alert" className="min-h-5 text-sm text-coral">
          {error ? t(`errors.${error}`) : null}
        </p>
      </div>
    </form>
  );
}
