"use client";

import { DownloadLink } from "@/components/ui/DownloadLink";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { Deal } from "@/lib/outreach/schemas";
import type { ProductionSettings } from "@/lib/production/schemas";
import { useToast } from "@/components/ui/Toast";
import { useCopy } from "@/components/ui/useCopy";

const field =
  "w-full rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";

type StepState = "done" | "current" | "todo";

/** Where an agreed deal is: address → agreement → product → brief → content → published. */
/** The creator's own page: the team copies the link, sees when it was opened, can replace it. */
function PortalLink({ runId, deal }: { runId: string; deal: Deal }) {
  const t = useTranslations("outreach.production.portal");
  const copy = useCopy();
  const locale = useLocale();
  const toast = useToast();
  const [viewed, setViewed] = useState<string | null | undefined>(undefined);
  const file = deal.production?.results?.invoice.file;

  async function get(method: "GET" | "POST") {
    const res = await fetch(`/api/runs/${runId}/deals/${deal.id}/portal`, { method, cache: "no-store" }).catch(() => null);
    if (!res?.ok) return toast(t("error"), "error");
    const data = (await res.json()) as { url: string; lastViewedAt: string | null };
    setViewed(data.lastViewedAt);
    await copy(data.url, t(method === "POST" ? "rotated" : "copied"));
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <span className="text-subtle" title={t("hint")}>
        {t("title")}
      </span>
      <button type="button" onClick={() => get("GET")} className="rounded-full border border-line-strong px-3 py-1 text-xs hover:bg-white/5">
        {t("copy")}
      </button>
      <button type="button" onClick={() => window.confirm(t("rotateConfirm")) && get("POST")} className="rounded-full px-2 py-1 text-xs text-subtle hover:text-fg">
        {t("rotate")}
      </button>
      {viewed !== undefined ? <span className="text-xs text-subtle">{viewed ? t("viewed", { date: new Date(viewed).toLocaleString(locale) }) : t("never")}</span> : null}
      {file ? (
        <DownloadLink href={`/api/runs/${runId}/deals/${deal.id}/invoice`} fallbackName={file.name} className="text-xs text-lilac underline underline-offset-4">
          {t("invoice")} ({file.name})
        </DownloadLink>
      ) : null}
    </div>
  );
}

export function ProductionSummary({ runId, deal }: { runId: string; deal: Deal }) {
  const t = useTranslations("outreach.production");
  const locale = useLocale();
  const p = deal.production!;
  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale) : "—");

  // A parcel has an address and a shipping step; a visit has its time; access, events and fees go straight to the agreement.
  const parcel = p.shipping.status !== "not_needed";
  const visit = Boolean(p.booking) || (!parcel && p.stage === "details" && !p.contract);
  const steps: { key: string; state: StepState }[] = [
    ...(parcel ? [{ key: "details", state: (p.address ? "done" : "current") as StepState }] : visit ? [{ key: "visit", state: (p.booking ? "done" : "current") as StepState }] : []),
    { key: "contract", state: p.contract?.status === "accepted" ? "done" : p.contract ? "current" : "todo" },
    ...(parcel ? [{ key: "shipping", state: (p.shipping.status === "shipped" || p.shipping.status === "ordered" ? "done" : p.address ? "current" : "todo") as StepState }] : []),
    { key: "brief", state: p.brief ? "done" : p.contract?.status === "accepted" ? "current" : "todo" },
    // Event coverage has no draft; UGC ends when the content is delivered, not published.
    ...(p.reviews.length || p.stage === "content" || !p.brief || p.delivered ? [{ key: "content", state: (p.stage === "approved" || p.stage === "published" ? "done" : p.stage === "content" ? "current" : "todo") as StepState }] : []),
    { key: p.delivered ? "delivered" : "published", state: p.stage === "published" ? "done" : p.stage === "approved" ? "current" : "todo" },
  ];
  const style: Record<StepState, string> = {
    done: "border-success/40 bg-success/10 text-success",
    current: "border-violet/50 bg-violet/10 text-fg",
    todo: "border-line text-subtle",
  };

  return (
    <div className="flex flex-col gap-3 border-t border-line px-4 py-3">
      <p className="eyebrow text-[10px]">{t("title")}</p>
      <ol className="flex flex-wrap gap-1.5">
        {steps.map((s) => (
          <li key={s.key} className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-xs ${style[s.state]}`}>
            {s.state === "done" ? "✓ " : ""}
            {t(`steps.${s.key}`)}
          </li>
        ))}
      </ol>
      {p.clientReview ? (
        <p
          className={`rounded-xl border px-3 py-2 text-sm ${p.clientReview.status === "pending" ? "border-violet/40 bg-violet/10 text-[#d8ccff]" : p.clientReview.status === "approved" ? "border-success/30 bg-success/5 text-success" : "border-coral/40 bg-coral/10 text-coral"}`}
        >
          {t(`clientReview.${p.clientReview.status}`)}
          {p.clientReview.comment ? <span className="mt-1 block text-muted">„{p.clientReview.comment}”</span> : null}
        </p>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        {p.discount ? (
          <div>
            <dt className="text-subtle">{t("discount")}</dt>
            <dd className="font-mono">
              {p.discount.code} · −{p.discount.percent}%
            </dd>
          </div>
        ) : null}
        {p.booking ? (
          <div>
            <dt className="text-subtle">{t("visitAt")}</dt>
            <dd>{new Date(p.booking.slot).toLocaleString(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</dd>
          </div>
        ) : null}
        {p.access ? (
          <div>
            <dt className="text-subtle">{t("access")}</dt>
            <dd className="break-all font-mono">{p.access.code}</dd>
          </div>
        ) : null}
        {deal.tracking ? (
          <div>
            <dt className="text-subtle">{t("link")}</dt>
            <dd>{t("linkStats", { clicks: deal.tracking.clicks, conversions: deal.tracking.conversions })}</dd>
          </div>
        ) : null}
        {parcel ? (
        <div>
          <dt className="text-subtle">{t("order")}</dt>
          <dd>
            {p.shipping.deliveredAt ? t("delivered") : t(`shippingStatus.${p.shipping.status}`)}
            {p.shipping.orderRef ? ` · ${p.shipping.orderRef}` : ""}
            {p.shipping.tracking ? (
              <span className="block text-xs">
                {p.shipping.tracking.url ? (
                  <a href={p.shipping.tracking.url} target="_blank" rel="noreferrer" className="font-mono underline underline-offset-4">
                    {p.shipping.tracking.code}
                  </a>
                ) : (
                  <span className="font-mono">{p.shipping.tracking.code}</span>
                )}
                {p.shipping.tracking.labelUrl ? (
                  <>
                    {" · "}
                    <a href={p.shipping.tracking.labelUrl} target="_blank" rel="noreferrer" className="text-lilac underline underline-offset-4">
                      {t("label")}
                    </a>
                  </>
                ) : null}
              </span>
            ) : null}
          </dd>
        </div>
        ) : null}
        <div>
          <dt className="text-subtle">{t("draftDue")}</dt>
          <dd>{date(p.draftDueAt)}</dd>
        </div>
        <div>
          <dt className="text-subtle">{t("publishDue")}</dt>
          <dd>
            {p.publishedUrl ? (
              <a href={p.publishedUrl} target="_blank" rel="noreferrer" className="text-success underline underline-offset-4">
                {t("viewPost")}
              </a>
            ) : (
              date(p.publishDueAt)
            )}
          </dd>
        </div>
      </dl>
      {p.results ? <ResultsLine deal={deal} /> : null}
      <PortalLink runId={runId} deal={deal} />
    </div>
  );
}

function ResultsLine({ deal }: { deal: Deal }) {
  const t = useTranslations("outreach.production.results");
  const locale = useLocale();
  const r = deal.production!.results!;
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const last = (k: "views" | "orders" | "revenue") => {
    for (let i = r.snapshots.length - 1; i >= 0; i--) if (typeof r.snapshots[i][k] === "number") return r.snapshots[i][k] as number;
    return null;
  };
  const labelStyle = { ambassador: "border-success/40 bg-success/10 text-success", one_off: "border-line-strong text-fg", no_repeat: "border-coral/40 text-coral" } as const;
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
      <span>
        <span className="text-subtle">{t("views")}: </span>
        {last("views") !== null ? compact.format(last("views")!) : "—"}
      </span>
      <span>
        <span className="text-subtle">{t("orders")}: </span>
        {last("orders") ?? "—"}
      </span>
      <span>
        <span className="text-subtle">{t("revenue")}: </span>
        {last("revenue") !== null ? `${compact.format(last("revenue")!)} ${r.snapshots.find((s) => s.currency)?.currency ?? ""}` : "—"}
      </span>
      <span>
        <span className="text-subtle">{t("invoice")}: </span>
        {t(`invoiceStatus.${r.invoice.status}`)}
      </span>
      {r.comments ? (
        <span title={[r.comments.summary, ...r.comments.questions].join(" · ")}>
          <span className="text-subtle">{t("comments")}: </span>
          <span className={r.comments.crisis ? "text-coral" : ""}>
            {t("sentiment", { positive: r.comments.positive, neutral: r.comments.neutral, negative: r.comments.negative })}
          </span>
        </span>
      ) : null}
      {r.rating ? (
        <span className={`rounded-full border px-2.5 py-0.5 text-xs ${labelStyle[r.rating.label]}`} title={r.rating.reasons.join(" · ")}>
          {t(`labels.${r.rating.label}`)} · {r.rating.score}
        </span>
      ) : null}
    </div>
  );
}

const list = (v: string) =>
  v
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

export function ProductionSettingsForm({ value, onChange }: { value: ProductionSettings; onChange: (s: ProductionSettings) => void }) {
  const t = useTranslations("outreach.production.settings");
  const set = <K extends keyof ProductionSettings>(k: K, v: ProductionSettings[K]) => onChange({ ...value, [k]: v });
  const num = (v: string) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const label = "flex flex-col gap-1.5 text-sm text-muted";

  return (
    <fieldset className="flex flex-col gap-4">
      <legend className="mb-3 text-[15px] font-medium text-fg">{t("title")}</legend>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={label}>
          {t("discountPercent")}
          <input type="number" min={0} max={90} className={`${field} h-11`} value={value.discountPercent} onChange={(e) => set("discountPercent", num(e.target.value))} />
        </label>
        <label className={label}>
          {t("draftDays")}
          <input type="number" min={1} max={60} className={`${field} h-11`} value={value.draftDays} onChange={(e) => set("draftDays", Math.max(1, num(e.target.value)))} />
        </label>
        <label className={label}>
          {t("publishDays")}
          <input type="number" min={1} max={90} className={`${field} h-11`} value={value.publishDays} onChange={(e) => set("publishDays", Math.max(1, num(e.target.value)))} />
        </label>
      </div>
      <label className={label}>
        {t("productsText")}
        <input className={`${field} h-11`} value={value.productsText} onChange={(e) => set("productsText", e.target.value)} />
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label className={label}>
          {t("variantIds")}
          <input className={`${field} h-11`} defaultValue={value.shopifyVariantIds.join(", ")} onBlur={(e) => set("shopifyVariantIds", list(e.target.value))} />
        </label>
        <label className={label}>
          {t("disclosureTags")}
          <input className={`${field} h-11`} defaultValue={value.disclosureTags.join(", ")} onBlur={(e) => set("disclosureTags", list(e.target.value))} />
        </label>
        <label className={label}>
          {t("mustMention")}
          <input className={`${field} h-11`} defaultValue={value.mustMention.join(", ")} onBlur={(e) => set("mustMention", list(e.target.value))} />
        </label>
      </div>
      <label className={label}>
        {t("contractTemplate")}
        <textarea rows={10} className={`${field} py-2 font-mono text-[13px]`} value={value.contractTemplate} onChange={(e) => set("contractTemplate", e.target.value)} />
        <span className="text-xs text-subtle">{t("templateHint")}</span>
      </label>
    </fieldset>
  );
}
