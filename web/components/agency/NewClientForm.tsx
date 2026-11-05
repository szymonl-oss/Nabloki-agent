"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import type { Client } from "@/lib/workspace";
import { useAgency } from "./AgencyContext";

export const fieldClass =
  "w-full rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

export function NewClientForm({
  onCancel,
  onCreated,
  initialUrl = "",
}: {
  onCancel?: () => void;
  /** Instead of opening the client's page (used by the welcome steps). */
  onCreated?: (client: Client) => void;
  initialUrl?: string;
}) {
  // A company adding another of its brands sees "brand" wording; an agency adds a client.
  const tc = useTranslations("agency.newClient");
  const { workspace } = useAgency();
  const tb = useTranslations("agency.newBrand");
  const t = (key: string) => (workspace?.kind === "brand" && tb.has(key) ? tb(key) : tc(key as never));
  const router = useRouter();
  const { reload } = useAgency();

  const [name, setName] = useState("");
  const [url, setUrl] = useState(initialUrl);
  const [brief, setBrief] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    // No website is fine: a social profile or marketplace link, or a description of the business.
    if (!name.trim() || (url.trim().length < 3 && brief.trim().length < 20)) {
      setError(t("errors.required"));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/clients", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, url, brief }),
    });
    const data = (await res.json().catch(() => ({}))) as { client?: Client; error?: string };
    if (res.ok && data.client) {
      await reload();
      if (onCreated) onCreated(data.client);
      else router.push(`/app/c/${data.client.id}`);
      return;
    }
    setBusy(false);
    const known = ["name_required", "name_too_long", "invalid_url", "brief_too_long", "url_or_description"];
    setError(
      res.status === 400
        ? t(`errors.${known.includes(data.error ?? "") ? data.error : "url"}`)
        : t(res.status === 403 ? "errors.plan_limit" : res.status === 402 ? (data.error === "unverified" ? "errors.unverified" : "errors.read_only") : "errors.generic"),
    );
  }

  return (
    <form onSubmit={submit} noValidate className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="new-client-title">
      <div>
        <h2 id="new-client-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{t("subtitle")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("name")}</span>
          <input className={`${fieldClass} h-11`} value={name} onChange={(e) => setName(e.target.value)} placeholder={t("namePlaceholder")} autoFocus />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("url")}</span>
          <input className={`${fieldClass} h-11`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={t("urlPlaceholder")} inputMode="url" />
          <span className="text-xs text-subtle">{t("urlHint")}</span>
        </label>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm text-muted">{t("brief")}</span>
        <textarea className={`${fieldClass} py-2.5`} rows={3} maxLength={4000} value={brief} onChange={(e) => setBrief(e.target.value)} placeholder={t("briefPlaceholder")} />
        <span className="text-xs text-subtle">{url.trim() ? t("briefHint") : t("briefNoSite")}</span>
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy} className={buttonClass("primary", "")}>
          {busy ? t("saving") : t("submit")}
        </button>
        {onCancel ? (
          <button type="button" onClick={onCancel} className={buttonClass("secondary")}>
            {t("cancel")}
          </button>
        ) : null}
        <p role="status" className="text-sm text-coral">
          {error}
        </p>
      </div>
    </form>
  );
}
