"use client";

import { useMe } from "@/components/auth/useMe";
import { CONTACT_EMAIL } from "@/lib/contact";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { PublicConnection } from "@/lib/integrations";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAgency } from "./AgencyContext";
import { fieldClass } from "./NewClientForm";

type Data = { connections: PublicConnection[]; oauth: { google: boolean; microsoft: boolean }; slack: boolean; secrets: boolean; managedAddress: string | null };

const PRESETS = {
  gmail: { smtpHost: "smtp.gmail.com", smtpPort: "465", imapHost: "imap.gmail.com", imapPort: "993" },
  microsoft: { smtpHost: "smtp.office365.com", smtpPort: "587", imapHost: "outlook.office365.com", imapPort: "993" },
  other: { smtpHost: "", smtpPort: "465", imapHost: "", imapPort: "993" },
} as const;

function Status({ c }: { c: PublicConnection }) {
  const t = useTranslations("agency.integrations");
  return c.status === "ok" ? (
    <span className="rounded-full border border-success/40 px-2 py-0.5 text-xs text-success">{t("ok")}</span>
  ) : (
    <span className="rounded-full border border-coral/40 bg-coral/10 px-2 py-0.5 text-xs text-coral" title={c.lastError ?? undefined}>
      {t("error")}
    </span>
  );
}

function Row({
  kind,
  title,
  hint,
  own: c,
  parent,
  onTest,
  onRemove,
}: {
  kind: PublicConnection["kind"];
  title: string;
  hint: string;
  own: PublicConnection | null;
  parent: PublicConnection | null;
  onTest: (id: string) => void;
  onRemove: (id: string) => void;
}) {
  const t = useTranslations("agency.integrations");
  return (
    <div className="flex flex-col gap-3 rounded-2xl border border-line p-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="font-medium">{title}</p>
        {c ? (
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="truncate">{c.label}</span>
            <Status c={c} />
            <span className="text-xs text-subtle">{t(`providers.${c.provider}`)}</span>
          </p>
        ) : parent ? (
          <p className="mt-1 text-sm text-muted">{t("inherited", { label: parent.label })}</p>
        ) : (
          <p className="mt-1 text-sm text-subtle">{hint}</p>
        )}
        {c?.status === "error" && c.lastError ? <p className="mt-1 text-xs text-coral">{c.lastError}</p> : null}
      </div>
      {c ? (
        <div className="flex shrink-0 gap-2">
          {kind !== "notify" ? (
            <button type="button" onClick={() => onTest(c.id)} className={buttonClass("secondary", "h-9 px-3 text-sm")}>
              {t("test")}
            </button>
          ) : null}
          <button type="button" onClick={() => onRemove(c.id)} className={buttonClass("secondary", "h-9 px-3 text-sm !border-coral/40 !text-coral")}>
            {t("remove")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Mailbox, Shopify and (for the agency) notifications: per client, with the agency's defaults as fallback. */
export function Integrations({ clientId }: { clientId: string | null }) {
  const t = useTranslations("agency.integrations");
  // Setup details (names of server settings) are for the platform admin; others get a plain note.
  const me = useMe();
  const tech = (key: "noSecretKey" | "oauthMissing" | "slackApp.missing" | "errors.secret_key_missing") => (me?.role === "admin" ? t(key) : t("notEnabled", { email: CONTACT_EMAIL }));
  const locale = useLocale();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const { workspace } = useAgency();
  const brand = workspace?.kind === "brand";
  const [form, setForm] = useState<"smtp" | "shopify" | "notify" | "shipping" | null>(null);
  const [preset, setPreset] = useState<keyof typeof PRESETS>("gmail");
  const [fields, setFields] = useState<Record<string, string>>({ ...PRESETS.gmail, user: "", pass: "", from: "", domain: "", token: "", slackWebhook: "", email: "", apiKey: "", fromName: "", fromStreet: "", fromCity: "", fromZip: "", fromCountry: "", fromPhone: "", weight: "500" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/integrations${clientId ? `?clientId=${clientId}` : ""}`, { cache: "no-store" });
    if (res.ok) setData((await res.json()) as Data);
  }, [clientId]);

  useEffect(() => {
    let alive = true;
    const first = () => alive && load();
    first();
    // Coming back from Google/Microsoft: say how it went.
    const result = new URL(window.location.href).searchParams.get("integration");
    if (result) {
      const kind = ["connected", "cancelled", "expired", "unavailable"].includes(result) ? result : "failed";
      toast(t(`oauth.${kind}`), kind === "connected" ? "ok" : "error");
      // Said once: a reload or a shared link doesn't repeat it.
      const clean = new URL(window.location.href);
      clean.searchParams.delete("integration");
      window.history.replaceState(window.history.state, "", clean);
    }
    return () => {
      alive = false;
    };
  }, [load, t, toast]);

  const own = (kind: PublicConnection["kind"]) => data?.connections.find((c) => c.kind === kind && c.clientId === clientId) ?? null;
  const inherited = (kind: PublicConnection["kind"]) => (clientId ? (data?.connections.find((c) => c.kind === kind && c.clientId === null) ?? null) : null);
  const set = (k: string, v: string) => setFields((f) => ({ ...f, [k]: v }));

  async function save(e: FormEvent, kind: "mailbox" | "shopify" | "notify" | "shipping") {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const body =
      kind === "mailbox"
        ? { kind, clientId, smtpHost: fields.smtpHost, smtpPort: fields.smtpPort, imapHost: fields.imapHost, imapPort: fields.imapPort, user: fields.user, pass: fields.pass, from: fields.from }
        : kind === "shopify"
          ? { kind, clientId, domain: fields.domain, token: fields.token }
          : kind === "shipping"
            ? {
                kind,
                clientId,
                apiKey: fields.apiKey,
                from: { name: fields.fromName, street1: fields.fromStreet, city: fields.fromCity, zip: fields.fromZip, country: fields.fromCountry, phone: fields.fromPhone || undefined },
                weightGrams: fields.weight || undefined,
              }
            : { kind, slackWebhook: fields.slackWebhook || null, email: fields.email || null };
    const res = await fetch("/api/integrations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    setBusy(false);
    if (res.ok) {
      setForm(null);
      setFields((f) => ({ ...f, pass: "", token: "", apiKey: "" }));
      toast(t("saved"));
      load();
      return;
    }
    const d = (await res.json().catch(() => ({}))) as { error?: string; detail?: string };
    setError(`${d.error === "secret_key_missing" ? tech("errors.secret_key_missing") : t(`errors.${d.error && ["connection_failed", "host_not_allowed", "invalid_shop_domain", "invalid_slack_webhook", "invalid_input"].includes(d.error) ? d.error : "generic"}`)}${d.detail ? ` (${d.detail})` : ""}`);
  }

  async function test(id: string) {
    const res = await fetch(`/api/integrations/${id}/test`, { method: "POST" });
    if (!res.ok) return;
    const { connection } = (await res.json()) as { connection: PublicConnection };
    toast(connection.status === "ok" ? t("testOk") : t("testFailed"), connection.status === "ok" ? "ok" : "error");
    load();
  }

  async function remove(id: string) {
    if (!window.confirm(t("confirmRemove"))) return;
    await fetch(`/api/integrations/${id}`, { method: "DELETE" });
    toast(t("removed"));
    load();
  }

  if (!data) return <div className="h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  const oauthHref = (p: "google" | "microsoft") => `/api/integrations/oauth/${p}/start?locale=${locale}${clientId ? `&clientId=${clientId}` : ""}`;
  const input = (k: string, label: string, props: Record<string, unknown> = {}) => (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm text-muted">{label}</span>
      <input className={`${fieldClass} h-11`} value={fields[k]} onChange={(e) => set(k, e.target.value)} {...props} />
    </label>
  );

  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby={`integrations-${clientId ?? "agency"}`}>
      <div>
        <h2 id={`integrations-${clientId ?? "agency"}`} className="text-lg font-semibold tracking-[-0.01em]">
          {clientId ? t(brand ? "titleBrand" : "titleClient") : t("titleAgency")}
        </h2>
        <p className="mt-1 text-sm text-muted">{clientId ? t(brand ? "subtitleBrand" : "subtitleClient") : t("subtitleAgency")}</p>
      </div>
      {!data.secrets ? <p className="rounded-2xl border border-coral/30 bg-coral/10 px-4 py-3 text-sm text-coral">{tech("noSecretKey")}</p> : null}

      <Row kind="mailbox" title={t("mailbox")} hint={data.managedAddress ? t("mailboxManagedHint", { address: data.managedAddress }) : t("mailboxHint")} own={own("mailbox")} parent={inherited("mailbox")} onTest={test} onRemove={remove} />
      {!own("mailbox") && !inherited("mailbox") && data.managedAddress ? (
        <p className="rounded-2xl border border-success/30 bg-success/5 px-4 py-3 text-sm">
          {t.rich("managed", { address: data.managedAddress, b: (chunks) => <span className="font-mono">{chunks}</span> })}
        </p>
      ) : null}
      {!own("mailbox") && data.secrets ? (
        <div className="flex flex-wrap gap-2">
          {(["google", "microsoft"] as const).map((p) =>
            data.oauth[p] ? (
              <a key={p} href={oauthHref(p)} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
                {t(`connect.${p}`)}
              </a>
            ) : (
              <span key={p} aria-disabled className={buttonClass("secondary", "h-10 cursor-not-allowed px-4 text-sm opacity-50")}>
                {t(`connect.${p}`)}
              </span>
            ),
          )}
          <button type="button" onClick={() => setForm(form === "smtp" ? null : "smtp")} aria-expanded={form === "smtp"} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("connect.smtp")}
          </button>
          {/* Why Google/Microsoft can't be used, visible (a hover tooltip can't be read on a phone). */}
          {!data.oauth.google || !data.oauth.microsoft ? <p className="w-full text-xs text-subtle">{tech("oauthMissing")}</p> : null}
        </div>
      ) : null}
      {form === "smtp" ? (
        <form onSubmit={(e) => save(e, "mailbox")} className="flex flex-col gap-4 rounded-2xl border border-line-strong p-4">
          <div role="radiogroup" aria-label={t("preset")} className="flex flex-wrap gap-2">
            {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={preset === p}
                onClick={() => {
                  setPreset(p);
                  setFields((f) => ({ ...f, ...PRESETS[p] }));
                }}
                className={`h-9 rounded-full border px-3 text-sm ${preset === p ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted"}`}
              >
                {t(`presets.${p}`)}
              </button>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {input("user", t("fields.user"), { type: "email", autoComplete: "off" })}
            {input("pass", t("fields.pass"), { type: "password", autoComplete: "new-password" })}
            {input("from", t("fields.from"), { type: "email", placeholder: t("fields.fromHint") })}
            <div />
            {input("smtpHost", t("fields.smtpHost"))}
            {input("smtpPort", t("fields.smtpPort"), { inputMode: "numeric" })}
            {input("imapHost", t("fields.imapHost"))}
            {input("imapPort", t("fields.imapPort"), { inputMode: "numeric" })}
          </div>
          <p className="text-xs text-subtle">{t("appPasswordHint")}</p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={busy} className={buttonClass("primary", "")}>
              {busy ? t("testing") : t("testAndSave")}
            </button>
            {error ? <p className="text-sm text-coral">{error}</p> : null}
          </div>
        </form>
      ) : null}

      <Row kind="shopify" title="Shopify" hint={t("shopifyHint")} own={own("shopify")} parent={inherited("shopify")} onTest={test} onRemove={remove} />
      {!own("shopify") && data.secrets ? (
        form === "shopify" ? (
          <form onSubmit={(e) => save(e, "shopify")} className="flex flex-col gap-4 rounded-2xl border border-line-strong p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {input("domain", t("fields.domain"), { placeholder: "marka.myshopify.com" })}
              {input("token", t("fields.token"), { type: "password", autoComplete: "off" })}
            </div>
            <p className="text-xs text-subtle">{t("shopifyHow")}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy} className={buttonClass("primary", "")}>
                {busy ? t("testing") : t("testAndSave")}
              </button>
              {error ? <p className="text-sm text-coral">{error}</p> : null}
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setForm("shopify")} className={buttonClass("secondary", "h-10 self-start px-4 text-sm")}>
            {t("connect.shopify")}
          </button>
        )
      ) : null}

      <Row kind="shipping" title={t("shipping")} hint={t("shippingHint")} own={own("shipping")} parent={inherited("shipping")} onTest={test} onRemove={remove} />
      {!own("shipping") && data.secrets ? (
        form === "shipping" ? (
          <form onSubmit={(e) => save(e, "shipping")} className="flex flex-col gap-4 rounded-2xl border border-line-strong p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {input("apiKey", t("fields.apiKey"), { type: "password", autoComplete: "off" })}
              {input("weight", t("fields.weight"), { inputMode: "numeric" })}
              {input("fromName", t("fields.fromName"))}
              {input("fromPhone", t("fields.fromPhone"), { type: "tel" })}
              {input("fromStreet", t("fields.fromStreet"))}
              {input("fromCity", t("fields.fromCity"))}
              {input("fromZip", t("fields.fromZip"))}
              {input("fromCountry", t("fields.fromCountry"), { placeholder: "PL, DE, US…", maxLength: 2 })}
            </div>
            <p className="text-xs text-subtle">{t("shippingHow")}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={busy} className={buttonClass("primary", "")}>
                {busy ? t("testing") : t("testAndSave")}
              </button>
              {error ? <p className="text-sm text-coral">{error}</p> : null}
            </div>
          </form>
        ) : (
          <button type="button" onClick={() => setForm("shipping")} className={buttonClass("secondary", "h-10 self-start px-4 text-sm")}>
            {t("connect.shipping")}
          </button>
        )
      ) : null}

      {clientId === null ? (
        <>
          <Row kind="notify" title={t("notify")} hint={t("notifyHint")} own={own("notify")} parent={inherited("notify")} onTest={test} onRemove={remove} />
          {data.secrets && own("notify")?.provider !== "slack_app" ? (
            <div className="flex flex-col gap-2 rounded-2xl border border-line p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm text-muted">{t("slackApp.hint")}</p>
              {data.slack ? (
                <a href={`/api/integrations/slack/start?locale=${locale}`} className={buttonClass("secondary", "h-10 shrink-0 px-4 text-sm")}>
                  {t("slackApp.connect")}
                </a>
              ) : (
                <div className="flex flex-col items-start gap-1 sm:items-end">
                  <span aria-disabled className={buttonClass("secondary", "h-10 shrink-0 cursor-not-allowed px-4 text-sm opacity-50")}>
                    {t("slackApp.connect")}
                  </span>
                  <span className="text-xs text-subtle">{tech("slackApp.missing")}</span>
                </div>
              )}
            </div>
          ) : null}
          {!own("notify") && data.secrets ? (
            form === "notify" ? (
              <form onSubmit={(e) => save(e, "notify")} className="flex flex-col gap-4 rounded-2xl border border-line-strong p-4">
                <div className="grid gap-3 sm:grid-cols-2">
                  {input("slackWebhook", t("fields.slack"), { placeholder: "https://hooks.slack.com/services/…" })}
                  {input("email", t("fields.notifyEmail"), { type: "email" })}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button type="submit" disabled={busy} className={buttonClass("primary", "")}>
                    {t("save")}
                  </button>
                  {error ? <p className="text-sm text-coral">{error}</p> : null}
                </div>
              </form>
            ) : (
              <button type="button" onClick={() => setForm("notify")} className={buttonClass("secondary", "h-10 self-start px-4 text-sm")}>
                {t("connect.notify")}
              </button>
            )
          ) : null}
        </>
      ) : null}
    </section>
  );
}
