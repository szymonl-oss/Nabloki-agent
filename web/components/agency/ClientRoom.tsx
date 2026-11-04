"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { BrandProfile } from "@/lib/agent/schemas";
import { defaultSettings } from "@/lib/outreach/policy";
import { outreachSettingsSchema, type OutreachSettings } from "@/lib/outreach/schemas";
import type { RunSummary } from "@/lib/summary";
import type { Client } from "@/lib/workspace";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { OutreachSettingsForm } from "@/components/outreach/OutreachSettingsForm";
import { useAgency } from "./AgencyContext";
import { Integrations } from "./Integrations";
import { fieldClass } from "./NewClientForm";
import { PromptBox } from "./PromptBox";

const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

function ClientSettings({ client, onSaved }: { client: Client; onSaved: (c: Client) => void }) {
  const t = useTranslations("agency.client");
  const brand = useAgency().workspace?.kind === "brand";
  const toast = useToast();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState<OutreachSettings>(
    () => client.settings ?? defaultSettings({ brand: { name: client.name } as BrandProfile, currency: locale === "pl" ? "PLN" : "EUR", locale: locale === "pl" ? "pl" : "en" }),
  );
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save() {
    const valid = outreachSettingsSchema.safeParse(value);
    if (!valid.success) {
      setState("error");
      return;
    }
    setState("saving");
    const res = await fetch(`/api/clients/${client.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ settings: valid.data }),
    });
    if (res.ok) {
      onSaved(((await res.json()) as { client: Client }).client);
      setState("saved");
      toast(t("saved"));
    } else setState("error");
  }

  return (
    <section className="card p-5 sm:p-6" aria-labelledby="client-settings-title">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 text-left">
        <span>
          <span id="client-settings-title" className="block text-lg font-semibold tracking-tight">
            {t("settings")}
          </span>
          <span className="mt-1 block text-sm text-muted">{client.settings ? t("settingsSet") : t(brand ? "settingsDefaultBrand" : "settingsDefault")}</span>
        </span>
        <span aria-hidden className={`text-muted transition-transform ${open ? "rotate-90" : ""}`}>
          →
        </span>
      </button>
      {open ? (
        <div className="mt-6 flex flex-col gap-6">
          <OutreachSettingsForm value={value} onChange={(s) => (setValue(s), setState("idle"))} />
          <div className="flex items-center gap-3">
            <button type="button" onClick={save} disabled={state === "saving"} className={buttonClass("primary", "disabled:opacity-60")}>
              {t("saveSettings")}
            </button>
            <p role="status" className={`text-sm ${state === "error" ? "text-coral" : "text-success"}`}>
              {state === "saved" ? t("saved") : state === "error" ? t("saveError") : null}
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}

export function ClientRoom({ clientId }: { clientId: string }) {
  const t = useTranslations("agency.client");
  const toast = useToast();
  const ts = useTranslations("app.status");
  const locale = useLocale();
  const { reload, workspace } = useAgency();
  const brand = workspace?.kind === "brand";
  const [client, setClient] = useState<Client | null>(null);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState({ name: "", url: "", brief: "" });
  const [saveError, setSaveError] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/clients/${clientId}`, { cache: "no-store" });
    if (res.status === 404 || res.status === 403) return setMissing(true);
    if (!res.ok) return;
    const data = (await res.json()) as { client: Client; runs: RunSummary[] };
    setClient(data.client);
    setRuns(data.runs);
  }, [clientId]);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && load();
    tick();
    const id = setInterval(tick, 10000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [load]);

  useEffect(() => {
    if (client) document.title = `${client.name} · Nabloki`;
  }, [client]);

  async function saveClient() {
    setSaveError(false);
    const res = await fetch(`/api/clients/${clientId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    if (!res.ok) return setSaveError(true);
    setClient(((await res.json()) as { client: Client }).client);
    setEditing(false);
    toast(t("saved"));
    reload();
  }

  if (missing) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-6 px-4 py-32 text-center">
        <p className="text-lg text-muted">{t("notFound")}</p>
        <Link href="/app" className={buttonClass("primary")}>
          {t("back")}
        </Link>
      </div>
    );
  }
  if (!client) return <div className="mx-auto mt-10 h-40 max-w-4xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 px-4 pt-10 pb-20 sm:px-8">
      <header className="flex flex-col gap-4">
        {editing ? (
          <div className="card flex flex-col gap-4 p-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted">{t("name")}</span>
                <input className={`${fieldClass} h-11`} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted">{t("url")}</span>
                <input className={`${fieldClass} h-11`} value={draft.url} onChange={(e) => setDraft({ ...draft, url: e.target.value })} />
              </label>
            </div>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("brief")}</span>
              <textarea className={`${fieldClass} py-2.5`} rows={4} maxLength={4000} value={draft.brief} onChange={(e) => setDraft({ ...draft, brief: e.target.value })} />
              <span className="text-xs text-subtle">{t("briefHint")}</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={saveClient} className={buttonClass("primary")}>
                {t("save")}
              </button>
              <button type="button" onClick={() => setEditing(false)} className={buttonClass("secondary")}>
                {t("cancel")}
              </button>
              {saveError ? <p className="text-sm text-coral">{t("saveError")}</p> : null}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="eyebrow">{t(brand ? "eyebrowBrand" : "eyebrow")}</p>
              <h1 className="display mt-3 truncate text-[clamp(34px,5vw,56px)]">{client.name}</h1>
              <a href={client.url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-muted hover:text-fg">
                {host(client.url)} ↗
              </a>
              {client.brief ? <p className="mt-4 max-w-2xl whitespace-pre-line text-pretty text-sm text-muted">{client.brief}</p> : null}
            </div>
            <button
              type="button"
              onClick={() => {
                setDraft({ name: client.name, url: client.url, brief: client.brief });
                setEditing(true);
              }}
              className={buttonClass("secondary", "h-10 px-4 text-sm")}
            >
              {t("edit")}
            </button>
          </div>
        )}
      </header>

      <PromptBox clientId={client.id} clientName={client.name} />

      <section aria-labelledby="client-campaigns" className="flex flex-col gap-3">
        <h2 id="client-campaigns" className="text-lg font-semibold tracking-tight">
          {t("campaigns")}
        </h2>
        {runs.length === 0 ? (
          <p className="card px-5 py-4 text-sm text-muted">{t("noCampaigns")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {runs.map((r) => (
              <li key={r.id}>
                <Link href={`/app/${r.id}`} className="card flex flex-col gap-2 px-5 py-4 transition-colors hover:border-line-strong sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{r.brief.split("\n")[0] || r.brand || host(r.url)}</p>
                    <p className="truncate text-sm text-subtle">
                      {t("summary", { campaigns: r.campaigns, creators: r.creators, deals: r.deals })} · {new Date(r.updatedAt).toLocaleDateString(locale)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2 text-xs">
                    {r.demo ? <span className="rounded-full border border-violet/40 px-2.5 py-1 text-[#c4b5fd]">demo</span> : null}
                    {r.working ? <span className="rounded-full border border-success/40 px-2.5 py-1 text-success">{ts(r.status)}</span> : null}
                    {r.needsYou ? <span className="rounded-full border border-coral/40 bg-coral/10 px-2.5 py-1 text-coral">{t("needsYou", { count: r.needsYou })}</span> : null}
                    {r.agreed ? <span className="rounded-full border border-line-strong px-2.5 py-1">{t("agreed", { count: r.agreed })}</span> : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* A brand approves its creators' content itself: no separate client step. */}
      {brand ? null : (
      <label className="card flex cursor-pointer items-start gap-3 p-5 sm:p-6">
        <input
          type="checkbox"
          className="mt-1 size-4 accent-[var(--violet)]"
          checked={Boolean(client.requireClientContentApproval)}
          onChange={async (e) => {
            const res = await fetch(`/api/clients/${client.id}`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ requireClientContentApproval: e.target.checked }),
            });
            if (res.ok) {
              setClient(((await res.json()) as { client: Client }).client);
              toast(t("saved"));
            }
          }}
        />
        <span>
          <span className="block font-medium">{t("contentApproval")}</span>
          <span className="mt-1 block text-sm text-muted">{t("contentApprovalHint")}</span>
        </span>
      </label>
      )}

      {brand ? null : (
        <label className="card flex cursor-pointer items-start gap-3 p-5 sm:p-6">
          <input
            type="checkbox"
            className="mt-1 size-4 accent-[var(--violet)]"
            checked={Boolean(client.requireClientCreatorApproval)}
            onChange={async (e) => {
              const res = await fetch(`/api/clients/${client.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ requireClientCreatorApproval: e.target.checked }) });
              if (res.ok) {
                setClient(((await res.json()) as { client: Client }).client);
                toast(t("saved"));
              }
            }}
          />
          <span>
            <span className="block font-medium">{t("creatorApproval")}</span>
            <span className="mt-1 block text-sm text-muted">{t("creatorApprovalHint")}</span>
          </span>
        </label>
      )}

      {brand ? null : (
        <form
          className="card flex flex-col gap-2 p-5 sm:p-6"
          onSubmit={async (e) => {
            e.preventDefault();
            const value = String(new FormData(e.currentTarget).get("reportEmail") ?? "").trim();
            const res = await fetch(`/api/clients/${client.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reportEmail: value || null }) });
            if (res.ok) {
              setClient(((await res.json()) as { client: Client }).client);
              toast(t("saved"));
            } else toast(t("reportEmailInvalid"));
          }}
        >
          <label htmlFor="report-email" className="font-medium">
            {t("reportEmail")}
          </label>
          <p className="text-sm text-muted">{t("reportEmailHint")}</p>
          <div className="flex flex-wrap gap-2">
            <input id="report-email" name="reportEmail" type="email" defaultValue={client.reportEmail ?? ""} placeholder="marketing@klient.pl" className={`${fieldClass} h-11 min-w-0 flex-1`} />
            <button type="submit" className={buttonClass("secondary", "h-11 px-4 text-sm")}>
              {t("save")}
            </button>
          </div>
        </form>
      )}

      <ClientSettings key={client.id} client={client} onSaved={(c) => (setClient(c), reload())} />

      <Integrations clientId={client.id} />
    </div>
  );
}
