"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent } from "react";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";

type Status = "idle" | "submitting" | "success" | "error";
type Role = (typeof roles)[number];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const roles = ["brand", "agency", "other"] as const;
const times = ["any", "morning", "afternoon"] as const;

/** Buttons elsewhere on the page ("Book a call" on the brand or agency card) preset who's asking. */
export const TALK_EVENT = "nabloki:talk";

// Optional: a scheduling page (Cal.com, Calendly…). After the request the person picks a time there.
const BOOKING_URL = process.env.NEXT_PUBLIC_BOOKING_URL?.trim() || "";

const fieldClass =
  "h-12 w-full rounded-xl border border-line-strong bg-bg/70 px-4 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

/** The booking link with the person's name and email filled in (both tools read these). */
function bookingLink(name: string, email: string) {
  try {
    const url = new URL(BOOKING_URL);
    if (name) url.searchParams.set("name", name);
    url.searchParams.set("email", email);
    return url.toString();
  } catch {
    return null;
  }
}

/** The sales-call request: who, how to reach them, when suits them. */
export function WaitlistForm() {
  const t = useTranslations("cta");
  const locale = useLocale();
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [role, setRole] = useState<Role>("brand");
  const [sent, setSent] = useState<{ name: string; email: string } | null>(null);

  useEffect(() => {
    const onTalk = (e: Event) => {
      const kind = (e as CustomEvent<{ kind?: string }>).detail?.kind;
      if (kind === "brand" || kind === "agency") setRole(kind);
    };
    window.addEventListener(TALK_EVENT, onTalk);
    return () => window.removeEventListener(TALK_EVENT, onTalk);
  }, []);

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;

    if (!data.name?.trim()) return setError(t("errorName"));
    if (!EMAIL_RE.test(data.email ?? "")) return setError(t("errorEmail"));

    setError(null);
    setStatus("submitting");
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, role, locale }),
      });
      if (!res.ok) throw new Error(String(res.status));
      setSent({ name: data.name.trim(), email: data.email.trim() });
      setStatus("success");
    } catch {
      setStatus("error");
      setError(t("errorGeneric"));
    }
  }

  const booking = sent && BOOKING_URL ? bookingLink(sent.name, sent.email) : null;

  return (
    <div className="mt-10 w-full">
      <AnimatePresence mode="wait" initial={false}>
        {status === "success" ? (
          <motion.div
            key="success"
            role="status"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="mx-auto flex max-w-md flex-col items-center gap-4 rounded-2xl border border-success/30 bg-success/10 p-6 text-center"
          >
            <p className="flex items-start gap-3 text-left text-success">
              <CheckIcon className="mt-0.5 shrink-0" />
              {booking ? t("successBooking") : t("success")}
            </p>
            {booking ? (
              <a href={booking} target="_blank" rel="noopener noreferrer" className={buttonClass("primary", "h-12 px-6 text-base")}>
                {t("pickTime")}
              </a>
            ) : null}
          </motion.div>
        ) : (
          <motion.form key="form" exit={{ opacity: 0, y: -8 }} onSubmit={onSubmit} noValidate className="grid gap-3 text-left sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("name")}</span>
              <input name="name" autoComplete="name" required placeholder={t("namePlaceholder")} aria-invalid={error === t("errorName")} className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1.5">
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
              <select name="role" value={role} onChange={(e) => setRole(e.target.value as Role)} className={`${fieldClass} appearance-none`}>
                {roles.map((r) => (
                  <option key={r} value={r}>
                    {t(`roles.${r}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("phone")}</span>
              <input name="phone" type="tel" autoComplete="tel" placeholder={t("phonePlaceholder")} className={fieldClass} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("preferred")}</span>
              <select name="preferred" defaultValue="any" className={`${fieldClass} appearance-none`}>
                {times.map((w) => (
                  <option key={w} value={w}>
                    {t(`times.${w}`)}
                  </option>
                ))}
              </select>
            </label>

            {/* Honeypot: hidden from people, filled in by naive bots */}
            <input name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] size-px opacity-0" />

            <button type="submit" disabled={status === "submitting"} className={buttonClass("primary", "mt-2 h-12 w-full sm:col-span-2")}>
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
