"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { authField } from "./AuthShell";

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-muted">{label}</span>
      {children}
      {hint ? <span className="text-xs text-subtle">{hint}</span> : null}
    </label>
  );
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  return { ok: res.ok, error: data.error ?? null };
}

/** Only same-site paths are allowed as a redirect target after signing in. */
function safeNext(next: string | null, locale: string) {
  if (next && next.startsWith("/") && !next.startsWith("//")) return next;
  return `/${locale}/app`;
}

export function LoginForm() {
  const t = useTranslations("auth.login");
  const locale = useLocale();
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    setError(null);
    const r = await post("/api/auth/login", { email: f.email, password: f.password });
    if (r.ok) {
      router.push(safeNext(params.get("next"), locale));
      router.refresh();
      return;
    }
    setBusy(false);
    setError(["invalid_credentials", "too_many_attempts"].includes(r.error ?? "") ? r.error : "generic");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("email")}>
        <input name="email" type="email" autoComplete="email" required className={authField} />
      </Field>
      <Field label={t("password")}>
        <input name="password" type="password" autoComplete="current-password" required className={authField} />
      </Field>
      <p role="alert" className="min-h-5 text-sm text-coral">
        {error ? t(`errors.${error}`) : null}
      </p>
      <button type="submit" disabled={busy} className={buttonClass("primary", "h-12 w-full disabled:opacity-60")}>
        {busy ? t("submitting") : t("submit")}
      </button>
      <Link href="/forgot" className="self-center text-sm text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
        {t("forgot")}
      </Link>
      <p className="border-t border-line pt-4 text-center text-sm text-subtle">
        {t("noAccount")}{" "}
        <Link href="/#waitlist" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
          {t("waitlist")}
        </Link>
      </p>
    </form>
  );
}

export function RegisterForm() {
  const t = useTranslations("auth.register");
  const tl = useTranslations("auth.login");
  const locale = useLocale();
  const params = useSearchParams();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const known = ["email_taken", "password_too_short", "password_too_long", "invite_invalid", "invite_other_email", "invalid_input", "too_many_attempts"];

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if ((f.password ?? "").length < 10) {
      setError("password_too_short");
      return;
    }
    setBusy(true);
    setError(null);
    const r = await post("/api/auth/register", { name: f.name, email: f.email, password: f.password, invite: f.invite || null });
    if (r.ok) {
      router.push(`/${locale}/app`);
      router.refresh();
      return;
    }
    setBusy(false);
    setError(known.includes(r.error ?? "") ? r.error : "generic");
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("invite")}>
        <input name="invite" defaultValue={params.get("invite") ?? ""} autoComplete="off" className={`${authField} font-mono`} />
      </Field>
      <Field label={t("name")}>
        <input name="name" autoComplete="name" required className={authField} />
      </Field>
      <Field label={t("email")}>
        <input name="email" type="email" autoComplete="email" required className={authField} />
      </Field>
      <Field label={t("password")} hint={t("passwordHint")}>
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className={authField} />
      </Field>
      <p role="alert" className="min-h-5 text-sm text-coral">
        {error ? t(`errors.${error}`) : null}
      </p>
      <button type="submit" disabled={busy} className={buttonClass("primary", "h-12 w-full disabled:opacity-60")}>
        {busy ? t("submitting") : t("submit")}
      </button>
      <p className="border-t border-line pt-4 text-center text-sm text-subtle">
        {t("haveAccount")}{" "}
        <Link href="/login" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
          {tl("submit")}
        </Link>
      </p>
    </form>
  );
}

export function ForgotForm() {
  const t = useTranslations("auth.forgot");
  const tl = useTranslations("auth.login");
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "busy" | "sent" | "not_configured">("idle");

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setState("busy");
    const r = await post("/api/auth/forgot", { email: f.email, locale });
    setState(r.error === "mail_not_configured" ? "not_configured" : "sent");
  }

  if (state === "sent" || state === "not_configured") {
    return (
      <div className="flex flex-col gap-4 text-center">
        <p role="status" className={state === "sent" ? "text-success" : "text-coral"}>
          {t(state === "sent" ? "sent" : "notConfigured")}
        </p>
        <Link href="/login" className="text-sm text-muted underline underline-offset-4 hover:text-fg">
          {t("back")}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={tl("email")}>
        <input name="email" type="email" autoComplete="email" required className={authField} />
      </Field>
      <button type="submit" disabled={state === "busy"} className={buttonClass("primary", "h-12 w-full disabled:opacity-60")}>
        {t("submit")}
      </button>
      <Link href="/login" className="self-center text-sm text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
        {t("back")}
      </Link>
    </form>
  );
}

export function ResetForm() {
  const t = useTranslations("auth.reset");
  const tl = useTranslations("auth.login");
  const tr = useTranslations("auth.register");
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const r = await post("/api/auth/reset", { token: params.get("token") ?? "", password: f.password });
    if (r.ok) setDone(true);
    else setError(["reset_invalid", "password_too_short"].includes(r.error ?? "") ? r.error : "generic");
  }

  if (done) {
    return (
      <div className="flex flex-col gap-4 text-center">
        <p role="status" className="text-success">
          {t("done")}
        </p>
        <Link href="/login" className={buttonClass("primary", "w-full")}>
          {tl("submit")}
        </Link>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Field label={t("password")} hint={tr("passwordHint")}>
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className={authField} />
      </Field>
      <p role="alert" className="min-h-5 text-sm text-coral">
        {error ? t(`errors.${error}`) : null}
      </p>
      <button type="submit" className={buttonClass("primary", "h-12 w-full")}>
        {t("submit")}
      </button>
    </form>
  );
}
