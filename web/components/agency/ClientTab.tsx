"use client";

import { Link } from "@/i18n/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { freshClientFeedback, type Run } from "@/lib/agent/schemas";
import type { ShareLink } from "@/lib/share";

type Share = ShareLink & { active: boolean };
import type { RunControl } from "@/components/app/useRun";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { ClientVoteBadge } from "@/components/app/ClientVoteBadge";
import { useCopy } from "@/components/ui/useCopy";

export function ClientTab({ ctl, onSent }: { ctl: RunControl; onSent: () => void }) {
  const t = useTranslations("agency.clientTab");
  const copy = useCopy();
  const locale = useLocale();
  const toast = useToast();
  const { run, restartPolling } = ctl;
  const [shares, setShares] = useState<Share[] | null>(null);
  const [showPrices, setShowPrices] = useState(false);
  const [showResults, setShowResults] = useState(true);
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/runs/${run.id}/shares`, { cache: "no-store" });
    if (res.ok) setShares(((await res.json()) as { shares: Share[] }).shares);
  }, [run.id]);

  useEffect(() => {
    let alive = true;
    const first = () => alive && load();
    first();
    return () => {
      alive = false;
    };
  }, [load]);

  async function create() {
    setError(null);
    setCopied(false);
    const res = await fetch(`/api/runs/${run.id}/shares`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ showPrices, showResults }),
    });
    if (!res.ok) return setError(t("errors.generic"));
    setCreated(((await res.json()) as { url: string }).url);
    toast(t("createdToast"));
    load();
  }

  async function patch(id: string, body: Partial<Pick<ShareLink, "revoked" | "showPrices" | "showResults">>) {
    const res = await fetch(`/api/runs/${run.id}/shares/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      toast(body.revoked ? t("revokedToast") : t("savedToast"));
      load();
    }
  }

  async function applyFeedback() {
    setAsking(true);
    setError(null);
    const res = await fetch(`/api/runs/${run.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: t("applyPrompt") }),
    });
    setAsking(false);
    if (res.ok) {
      onSent();
      restartPolling((await res.json()) as Run);
    } else setError(t(res.status === 409 ? "errors.busy" : "errors.generic"));
  }

  const fresh = freshClientFeedback(run);
  const freshIds = new Set([...fresh.campaigns, ...fresh.creators].map((x) => x.id));
  const rated = [
    ...run.campaigns.filter((c) => !c.archived && c.clientFeedback).map((c) => ({ id: c.id, kind: "campaign" as const, name: c.name, f: c.clientFeedback! })),
    ...run.creators.filter((c) => !c.archived && c.clientFeedback).map((c) => ({ id: c.id, kind: "creator" as const, name: c.name, f: c.clientFeedback! })),
  ].sort((a, b) => b.f.at.localeCompare(a.f.at));
  const active = (s: Share) => s.active;
  const check = "size-4 accent-[var(--violet)]";

  return (
    <div className="flex flex-col gap-6 pb-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h2 className="display mt-3 text-[clamp(30px,4vw,44px)]">{t("title")}</h2>
        <p className="mt-3 max-w-2xl text-pretty text-muted">{t("subtitle")}</p>
        <Link href={`/app/${run.id}/report?from=client`} className={buttonClass("secondary", "mt-4 h-9 px-4 text-sm")}>
          {t("pdf")}
        </Link>
      </header>

      <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="share-new">
        <h3 id="share-new" className="text-lg font-semibold tracking-[-0.01em]">
          {t("newLink")}
        </h3>
        <div className="flex flex-col gap-2 text-sm text-muted">
          <label className="flex items-center gap-2">
            <input type="checkbox" className={check} checked={showPrices} onChange={(e) => setShowPrices(e.target.checked)} />
            {t("showPrices")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" className={check} checked={showResults} onChange={(e) => setShowResults(e.target.checked)} />
            {t("showResults")}
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={create} disabled={!run.campaigns.some((c) => !c.archived)} className={buttonClass("primary", "")}>
            {t("create")}
          </button>
          <span className="text-xs text-subtle">{t("hint")}</span>
        </div>
        {created ? (
          <div className="flex flex-col gap-2 rounded-2xl border border-success/30 bg-success/5 p-4 text-sm">
            <p className="text-success">{t("created")}</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-lg bg-bg/70 px-3 py-2 font-mono text-xs">{created}</code>
              <button type="button" onClick={async () => { if (await copy(created, t("copied"))) setCopied(true); }} className={buttonClass("secondary", "h-9 px-3 text-sm")}>
                {copied ? t("copied") : t("copy")}
              </button>
              <a href={created} target="_blank" rel="noreferrer" className={buttonClass("secondary", "h-9 px-3 text-sm")}>
                {t("open")} ↗
              </a>
            </div>
          </div>
        ) : null}
        {error ? <p className="text-sm text-coral">{error}</p> : null}
      </section>

      {shares?.length ? (
        <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="share-list">
          <h3 id="share-list" className="text-lg font-semibold tracking-[-0.01em]">
            {t("links")}
          </h3>
          <ul className="flex flex-col divide-y divide-line">
            {shares.map((s) => (
              <li key={s.id} className="flex flex-col gap-2 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className={active(s) ? "text-fg" : "text-subtle line-through"}>
                    {t("linkFrom", { date: new Date(s.createdAt).toLocaleDateString(locale) })} · {s.showPrices ? t("withPrices") : t("noPrices")}
                  </p>
                  <p className="text-xs text-subtle">
                    {s.revoked
                      ? t("revoked")
                      : active(s)
                        ? t("expires", { date: new Date(s.expiresAt).toLocaleDateString(locale) })
                        : t("expired")}
                    {s.lastViewedAt ? ` · ${t("viewed", { date: new Date(s.lastViewedAt).toLocaleString(locale) })}` : ` · ${t("notViewed")}`}
                  </p>
                </div>
                {active(s) ? (
                  <div className="flex shrink-0 gap-2">
                    <button type="button" onClick={() => patch(s.id, { showPrices: !s.showPrices })} className={buttonClass("secondary", "h-8 px-3 text-xs")}>
                      {s.showPrices ? t("hidePrices") : t("revealPrices")}
                    </button>
                    <button type="button" onClick={() => patch(s.id, { revoked: true })} className={buttonClass("secondary", "h-8 px-3 text-xs !border-coral/40 !text-coral")}>
                      {t("revoke")}
                    </button>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="client-feedback">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 id="client-feedback" className="text-lg font-semibold tracking-[-0.01em]">
            {t("feedback")}
            {freshIds.size ? <span className="ml-2 rounded-full bg-coral/15 px-2 py-0.5 text-sm text-coral">{t("new", { count: freshIds.size })}</span> : null}
          </h3>
          {freshIds.size ? (
            <button type="button" onClick={applyFeedback} disabled={asking || run.chatBusy} className={buttonClass("primary", "h-10 px-4 text-sm")}>
              {t("apply")}
            </button>
          ) : null}
        </div>
        {rated.length === 0 ? (
          <p className="text-sm text-muted">{t("noFeedback")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {rated.map((r) => (
              <li key={r.id} className="flex flex-col gap-1.5 rounded-2xl border border-line px-4 py-3 text-sm">
                <p className="flex flex-wrap items-center gap-2">
                  <span className="eyebrow text-[10px]">{t(`kinds.${r.kind}`)}</span>
                  <span className="font-medium">{r.name}</span>
                  {freshIds.has(r.id) ? <span className="rounded-full bg-coral/15 px-1.5 text-[11px] text-coral">{t("newOne")}</span> : null}
                  <span className="ml-auto text-xs text-subtle">{new Date(r.f.at).toLocaleString(locale)}</span>
                </p>
                <ClientVoteBadge feedback={{ ...r.f, comment: null, vote: r.f.vote }} />
                {r.f.comment ? <p className="text-muted">{r.f.comment}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
