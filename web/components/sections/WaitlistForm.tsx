"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";

type Status = "idle" | "submitting" | "success" | "error";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const roles = ["brand", "agency", "other"] as const;

const fieldClass =
  "h-12 w-full rounded-xl border border-line-strong bg-bg/70 px-4 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

export function WaitlistForm() {
  const t = useTranslations("cta");
  const locale = useLocale();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;

    if (!EMAIL_RE.test(data.email ?? "")) {
      setError(t("errorEmail"));
      return;
    }

    setError(null);
    setStatus("submitting");
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, locale }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setStatus("success");
    } catch {
      setStatus("error");
      setError(t("errorGeneric"));
    }
  }

  return (
    <div className="mt-10 w-full">
      <AnimatePresence mode="wait" initial={false}>
        {status === "success" ? (
          <motion.p
            key="success"
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mx-auto flex max-w-md items-start gap-3 rounded-2xl border border-success/30 bg-success/10 p-5 text-left text-success"
          >
            <CheckIcon className="mt-0.5 shrink-0" />
            {t("success")}
          </motion.p>
        ) : (
          <motion.form
            key="form"
            exit={{ opacity: 0, y: -8 }}
            onSubmit={onSubmit}
            noValidate
            className="grid gap-3 text-left sm:grid-cols-2"
          >
            <label className="flex flex-col gap-1.5 sm:col-span-2">
              <span className="text-sm text-muted">{t("email")}</span>
              <input
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder={t("emailPlaceholder")}
                aria-invalid={error === t("errorEmail")}
                aria-describedby={error ? "waitlist-error" : undefined}
                className={fieldClass}
              />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("brand")}</span>
              <input name="brand" autoComplete="organization" placeholder={t("brandPlaceholder")} className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("role")}</span>
              <select name="role" defaultValue="agency" className={`${fieldClass} appearance-none`}>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {t(`roles.${role}`)}
                  </option>
                ))}
              </select>
            </label>

            {/* Honeypot: hidden from people, filled in by naive bots */}
            <input
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="absolute -left-[9999px] size-px opacity-0"
            />

            <button
              type="submit"
              disabled={status === "submitting"}
              className={buttonClass("primary", "mt-2 h-12 w-full disabled:opacity-60 sm:col-span-2")}
            >
              {status === "submitting" ? t("submitting") : t("submit")}
            </button>

            <p id="waitlist-error" role="alert" className="min-h-5 text-sm text-coral sm:col-span-2">
              {error}
            </p>
            <p className="text-xs text-subtle sm:col-span-2">{t("consent")}</p>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
