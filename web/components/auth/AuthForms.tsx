"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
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

/**
 * Someone already signed in who opens the sign-in or sign-up page goes straight on to the app
 * (or to `next`). While that's being checked the form stays hidden, so it doesn't flash.
 * A failed check just shows the form.
 */
function useSignedInRedirect(locale: string) {
  const router = useRouter();
  const params = useSearchParams();
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { user: null }))
      .then((d: { user: unknown }) => {
        if (!alive) return;
        if (d.user) router.replace(safeNext(params.get("next"), locale));
        else setChecking(false);
      })
      .catch(() => alive && setChecking(false));
    return () => {
      alive = false;
    };
  }, [router, params, locale]);
  return checking;
}

function Checking() {
  return <div aria-busy className="h-72 animate-pulse rounded-2xl bg-white/[0.03]" />;
}

/** Open sign-up on this installation? (Then "no account yet" leads to sign-up, not to a sales call.) */
function useOpenSignup() {
  const [open, setOpen] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { openSignup: false }))
      .then((d: { openSignup: boolean }) => alive && setOpen(d.openSignup))
      .catch(() => alive && setOpen(false));
    return () => {
      alive = false;
    };
  }, []);
  return open;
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
  const checking = useSignedInRedirect(locale);
  const openSignup = useOpenSignup();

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
    setError(["invalid_credentials", "too_many_attempts", "database_missing", "admin_not_registered"].includes(r.error ?? "") ? r.error : "generic");
  }

  if (checking) return <Checking />;
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {params.get("deleted") ? (
        <p role="status" className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">
          {t("deleted")}
        </p>
      ) : null}
      <Field label={t("email")}>
        <input name="email" type="email" autoComplete="email" required className={authField} />
      </Field>
      <Field label={t("password")}>
        <input name="password" type="password" autoComplete="current-password" required className={authField} />
      </Field>
      <p role="alert" className="min-h-5 text-sm text-coral">
        {error ? t(`errors.${error}`) : null}
      </p>
      <button type="submit" disabled={busy} className={buttonClass("primary", "h-12 w-full")}>
        {busy ? t("submitting") : t("submit")}
      </button>
      <Link href="/forgot" className="self-center text-sm text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
        {t("forgot")}
      </Link>
      <p className="border-t border-line pt-4 text-center text-sm text-subtle">
        {t("noAccount")}{" "}
        <Link href={openSignup ? "/register" : "/#demo"} className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
          {t(openSignup ? "signUp" : "waitlist")}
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
  // Open sign-up (brand or agency) when the installation allows it; otherwise invitations only.
  const [open, setOpen] = useState<boolean | null>(null);
  const [kind, setKind] = useState<"brand" | "agency">(params.get("kind") === "agency" ? "agency" : "brand");
  const [hasInvite, setHasInvite] = useState(Boolean(params.get("invite")));
  const checking = useSignedInRedirect(locale);
  const known = ["email_taken", "password_too_short", "password_too_long", "invite_invalid", "invite_other_email", "invalid_input", "invalid_url", "url_required", "too_many_attempts", "database_missing", "admin_email_missing"];

  useEffect(() => {
    let alive = true;
    fetch("/api/auth/config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { openSignup: false }))
      .then((d: { openSignup: boolean }) => alive && setOpen(d.openSignup))
      .catch(() => alive && setOpen(false));
    return () => {
      alive = false;
    };
  }, []);

  const self = open === true && !hasInvite;

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if ((f.password ?? "").length < 10) {
      setError("password_too_short");
      return;
    }
    setBusy(true);
    setError(null);
    const body = self
      ? { name: f.name, email: f.email, password: f.password, invite: null, kind, company: f.company || null, url: kind === "brand" ? f.url || null : null, locale, ui: locale }
      : { name: f.name, email: f.email, password: f.password, invite: f.invite || null, locale, ui: locale };
    const r = await post("/api/auth/register", body);
    if (r.ok) {
      router.push(`/${locale}/app`);
      router.refresh();
      return;
    }
    setBusy(false);
    setError(known.includes(r.error ?? "") ? r.error : "generic");
  }

  if (open === null) return <div className="h-72 animate-pulse rounded-2xl bg-white/[0.03]" />;

  if (checking) return <Checking />;
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {self ? (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm text-muted">{t("kind")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["brand", "agency"] as const).map((k) => (
              <label key={k} className={`flex cursor-pointer flex-col gap-0.5 rounded-xl border px-3 py-2.5 text-sm transition-colors ${kind === k ? "border-violet bg-violet/10" : "border-line-strong hover:border-white/30"}`}>
                <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
                <span className="font-medium">{t(`kinds.${k}`)}</span>
                <span className="text-xs text-subtle">{t(`kinds.${k}Hint`)}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <Field label={t("invite")}>
          <input name="invite" defaultValue={params.get("invite") ?? ""} autoComplete="off" className={`${authField} font-mono`} />
        </Field>
      )}
      <Field label={t("name")}>
        <input name="name" autoComplete="name" required className={authField} />
      </Field>
      {self ? (
        <Field label={t(kind === "brand" ? "companyBrand" : "companyAgency")}>
          <input name="company" autoComplete="organization" required className={authField} />
        </Field>
      ) : null}
      {self && kind === "brand" ? (
        <Field label={t("url")} hint={t("urlHint")}>
          <input name="url" inputMode="url" autoComplete="url" placeholder="twojsklep.pl" required className={authField} />
        </Field>
      ) : null}
      <Field label={t("email")}>
        <input name="email" type="email" autoComplete="email" required className={authField} />
      </Field>
      <Field label={t("password")} hint={t("passwordHint")}>
        <input name="password" type="password" autoComplete="new-password" minLength={10} required className={authField} />
      </Field>
      <p role="alert" className="min-h-5 text-sm text-coral">
        {error ? t(`errors.${error}`) : null}
      </p>
      <button type="submit" disabled={busy} className={buttonClass("primary", "h-12 w-full")}>
        {busy ? t("submitting") : t("submit")}
      </button>
      {open ? (
        <button type="button" onClick={() => setHasInvite((v) => !v)} className="text-sm text-subtle underline-offset-4 hover:text-fg hover:underline">
          {t(hasInvite ? "noInvite" : "haveInvite")}
        </button>
      ) : null}
      <p className="border-t border-line pt-4 text-center text-sm text-subtle">
        {t("haveAccount")}{" "}
        <Link href="/login" className="text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
          {tl("submit")}
        </Link>
      </p>
    </form>
  );
}

/** The link from the confirmation email. */
export function VerifyEmail() {
  const t = useTranslations("auth.verify");
  const params = useSearchParams();
  const token = params.get("token");
  const [state, setState] = useState<"busy" | "ok" | "error">(token ? "busy" : "error");

  useEffect(() => {
    if (!token) return;
    let alive = true;
    post("/api/auth/verify", { token }).then((r) => alive && setState(r.ok ? "ok" : "error"));
    return () => {
      alive = false;
    };
  }, [token]);

  return (
    <div className="flex flex-col gap-4 text-center">
      <p role="status" className={state === "ok" ? "text-success" : state === "error" ? "text-coral" : "text-muted"}>
        {t(state)}
      </p>
      {state !== "busy" ? (
        <Link href="/app" className={buttonClass(state === "ok" ? "primary" : "secondary", "h-12 w-full")}>
          {t(state === "ok" ? "start" : "back")}
        </Link>
      ) : null}
    </div>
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
      <button type="submit" disabled={state === "busy"} className={buttonClass("primary", "h-12 w-full")}>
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
