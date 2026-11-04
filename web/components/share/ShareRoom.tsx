"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import type { ShareView } from "@/lib/share/view";
import { PlatformIcon } from "@/components/app/PlatformIcon";

type Vote = "up" | "down" | null;
type Rated = { id: string; clientFeedback: { vote: Vote; comment: string | null } | null };

const REFRESH_MS = 15000;

function RateBox({ item, kind, onSave }: { item: Rated; kind: "campaign" | "creator"; onSave: (kind: "campaign" | "creator", id: string, vote: Vote, comment: string | null) => Promise<boolean> }) {
  const t = useTranslations("share");
  const [vote, setVote] = useState<Vote>(item.clientFeedback?.vote ?? null);
  const [comment, setComment] = useState(item.clientFeedback?.comment ?? "");
  const [open, setOpen] = useState(Boolean(item.clientFeedback?.comment));
  const [state, setState] = useState<"idle" | "saving" | "saved" | "error">("idle");

  async function save(nextVote: Vote, nextComment: string) {
    setState("saving");
    const ok = await onSave(kind, item.id, nextVote, nextComment.trim() || null);
    setState(ok ? "saved" : "error");
  }

  const btn = (value: "up" | "down") => {
    const on = vote === value;
    const color = on ? (value === "up" ? "border-success/60 bg-success/15 text-success" : "border-coral/60 bg-coral/15 text-coral") : "border-line-strong text-muted hover:text-fg";
    return (
      <button
        type="button"
        aria-pressed={on}
        onClick={() => {
          const next = on ? null : value;
          setVote(next);
          if (next === "down") setOpen(true);
          save(next, comment);
        }}
        className={`inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-sm transition-colors ${color}`}
      >
        <span aria-hidden>{value === "up" ? "👍" : "👎"}</span>
        {t(value === "up" ? "yes" : "no")}
      </button>
    );
  };

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {btn("up")}
        {btn("down")}
        {!open ? (
          <button type="button" onClick={() => setOpen(true)} className="h-9 px-2 text-sm text-muted underline-offset-4 hover:text-fg hover:underline">
            {t("comment")}
          </button>
        ) : null}
        <span role="status" className={`text-sm ${state === "error" ? "text-coral" : "text-success"}`}>
          {state === "saved" ? `✓ ${t("saved")}` : state === "error" ? t("error") : null}
        </span>
      </div>
      {open ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <label className="sr-only" htmlFor={`comment-${item.id}`}>
            {t("comment")}
          </label>
          <textarea
            id={`comment-${item.id}`}
            value={comment}
            onChange={(e) => (setComment(e.target.value), setState("idle"))}
            rows={2}
            maxLength={1000}
            placeholder={t("commentPlaceholder")}
            className="w-full flex-1 rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-[15px] text-fg placeholder:text-subtle outline-none focus:border-violet focus:ring-4 focus:ring-violet/20"
          />
          <button
            type="button"
            onClick={() => save(vote, comment)}
            disabled={state === "saving"}
            className="h-10 shrink-0 rounded-full bg-violet px-4 text-sm font-medium text-white disabled:opacity-60"
          >
            {t("save")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

type ContentReview = ShareView["contentReviews"][number];

/** Links in a draft (Drive, a private reel…) become clickable; the rest stays as text. */
function Submission({ text }: { text: string }) {
  const parts = text.split(/(https?:\/\/\S+)/g);
  return (
    <p className="whitespace-pre-line break-words rounded-xl bg-bg/60 px-3 py-2 text-sm">
      {parts.map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="text-violet underline underline-offset-4">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function ContentReviewCard({ item, onDecide }: { item: ContentReview; onDecide: (dealId: string, decision: "approve" | "changes", comment: string | null) => Promise<boolean> }) {
  const t = useTranslations("share.content");
  const [comment, setComment] = useState("");
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function decide(decision: "approve" | "changes") {
    if (decision === "changes" && !comment.trim()) return setAsking(true);
    setBusy(true);
    setError(false);
    const ok = await onDecide(item.dealId, decision, decision === "changes" ? comment : null);
    setBusy(false);
    if (!ok) setError(true);
  }

  return (
    <li className="card flex flex-col gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p>
          <span className="font-medium">{item.creatorName}</span>
          <span className="text-sm text-subtle"> · {item.campaignName}</span>
        </p>
        {item.status !== "pending" ? (
          <span className={`rounded-full border px-2.5 py-0.5 text-xs ${item.status === "approved" ? "border-success/40 text-success" : "border-coral/40 text-coral"}`}>{t(item.status === "approved" ? "approved" : "changesRequested")}</span>
        ) : null}
      </div>
      <Submission text={item.submission} />
      {item.status === "pending" ? (
        <>
          {asking ? (
            <textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              rows={3}
              maxLength={2000}
              autoFocus
              aria-label={t("commentLabel")}
              placeholder={t("commentPlaceholder")}
              className="w-full rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-[15px] text-fg placeholder:text-subtle outline-none focus:border-violet focus:ring-4 focus:ring-violet/20"
            />
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy} onClick={() => decide("approve")} className="h-10 rounded-full bg-violet px-4 text-sm font-medium text-white disabled:opacity-60">
              ✓ {t("approve")}
            </button>
            <button type="button" disabled={busy} onClick={() => decide("changes")} className="h-10 rounded-full border border-line-strong px-4 text-sm disabled:opacity-60">
              {asking ? t("sendChanges") : t("changes")}
            </button>
            {error ? <span className="text-sm text-coral">{t("error")}</span> : null}
          </div>
        </>
      ) : item.comment ? (
        <p className="text-sm text-muted">„{item.comment}”</p>
      ) : null}
    </li>
  );
}

export function ShareRoom({ token }: { token: string }) {
  const t = useTranslations("share");
  const ta = useTranslations("app");
  const locale = useLocale();
  const [view, setView] = useState<ShareView | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/share/${token}`, { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 404) return setMissing(true);
    if (res.ok) setView((await res.json()) as ShareView);
  }, [token]);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && load();
    tick();
    // The agency may still be refining the plan: pick up new campaigns quietly.
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [load]);

  const onSave = useCallback(
    async (kind: "campaign" | "creator", id: string, vote: Vote, comment: string | null) => {
      const res = await fetch(`/api/share/${token}/feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, vote, comment }),
      }).catch(() => null);
      if (!res?.ok) return false;
      setView((await res.json()) as ShareView);
      return true;
    },
    [token],
  );

  const onDecide = async (dealId: string, decision: "approve" | "changes", comment: string | null) => {
    const res = await fetch(`/api/share/${token}/content`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ dealId, decision, comment }),
    }).catch(() => null);
    if (!res?.ok) return false;
    setView((await res.json()) as ShareView);
    return true;
  };

  if (missing) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="display text-4xl">{t("notFound")}</h1>
        <p className="text-muted">{t("notFoundHint")}</p>
      </main>
    );
  }
  if (!view) return <main className="mx-auto mt-24 h-40 max-w-4xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  const fmt = (n: number, currency?: string) =>
    currency
      ? new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(n)
      : new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  const style = { "--violet": view.agency.brandColor } as CSSProperties;

  return (
    <div style={style} className="min-h-dvh">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[460px] bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--violet)_28%,transparent),transparent_65%)]" />
      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-6 sm:px-8">
        {view.agency.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the agency's own logo, any host
          <img src={view.agency.logoUrl} alt={view.agency.name} className="h-9 max-w-[180px] object-contain" referrerPolicy="no-referrer" />
        ) : (
          <p className="text-lg font-semibold tracking-[-0.01em]">{view.agency.name}</p>
        )}
        <div className="flex min-w-0 items-center gap-4">
          {view.brand ? <p className="hidden truncate text-sm text-muted sm:block">{t("preparedFor", { brand: view.brand.name })}</p> : null}
          <a href={`/${locale}/share/${token}/report`} className="shrink-0 rounded-full border border-line-strong px-4 py-2 text-sm hover:bg-white/5">
            {t("pdf")}
          </a>
        </div>
      </header>

      <main className="mx-auto flex max-w-5xl flex-col gap-10 px-4 pb-20 sm:px-8">
        <section className="pt-6">
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-4 text-[clamp(40px,7vw,80px)]">{view.brand?.name ?? view.agency.name}</h1>
          {view.brand ? <p className="mt-5 max-w-3xl text-pretty text-lg text-muted">{view.brand.summary}</p> : null}
          <p className="mt-6 max-w-3xl rounded-2xl border border-violet/40 bg-violet/10 px-4 py-3 text-[15px]">{t("intro", { agency: view.agency.name })}</p>
          {view.working ? <p className="mt-3 text-sm text-muted">{t("working")}</p> : null}
        </section>

        {view.offer ? (
          <section aria-labelledby="share-offer" className="flex flex-col gap-4">
            <h2 id="share-offer" className="text-2xl font-semibold tracking-[-0.01em]">
              {t("offer.title")}
            </h2>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              {(
                [
                  [t("offer.budget"), fmt(view.offer.budget, view.offer.currency)],
                  [t("offer.creators"), String(view.offer.creators)],
                  [t("offer.views"), `${fmt(view.offer.views.low)} – ${fmt(view.offer.views.high)}`],
                  view.offer.revenue
                    ? [t("offer.revenue"), `${fmt(view.offer.revenue.low, view.offer.currency)} – ${fmt(view.offer.revenue.high, view.offer.currency)}`]
                    : view.offer.cpm !== null
                      ? [t("offer.cpm"), fmt(view.offer.cpm, view.offer.currency)]
                      : null,
                ].filter((x): x is string[] => Boolean(x)) as [string, string][]
              ).map(([label, value]) => (
                <div key={label} className="card min-w-0 px-4 py-3">
                  <dt className="eyebrow text-[10px]">{label}</dt>
                  <dd className="display mt-1 break-words text-2xl sm:text-3xl">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="flex flex-wrap gap-2 text-sm">
              {view.offer.byTier.map((x) => (
                <span key={x.tier} className="rounded-full border border-line-strong px-3 py-1">
                  {ta(`creator.tiers.${x.tier}`)} × {x.count}
                  {x.spend !== null ? ` · ${fmt(x.spend, view.offer!.currency)}` : ""}
                </span>
              ))}
            </p>
            <p className="text-sm text-subtle">
              {t("offer.basis", {
                sources: [...view.offer.sources.map((x) => t(`offer.sources.${x}`)), ...(view.offer.salesFrom ? [t("offer.sources.sales", { n: view.offer.salesFrom })] : [])].join(", "),
              })}
            </p>
          </section>
        ) : null}

        {view.contentReviews.length ? (
          <section aria-labelledby="share-content" className="flex flex-col gap-4">
            <h2 id="share-content" className="text-2xl font-semibold tracking-[-0.01em]">
              {t("content.title")}
              {view.contentReviews.some((c) => c.status === "pending") ? (
                <span className="ml-2 rounded-full bg-violet/20 px-2 py-0.5 align-middle text-sm text-fg">{view.contentReviews.filter((c) => c.status === "pending").length}</span>
              ) : null}
            </h2>
            <p className="-mt-2 text-sm text-muted">{t("content.subtitle")}</p>
            <ul className="flex flex-col gap-3">
              {view.contentReviews.map((item) => (
                <ContentReviewCard key={item.dealId} item={item} onDecide={onDecide} />
              ))}
            </ul>
          </section>
        ) : null}

        <section aria-labelledby="share-campaigns" className="flex flex-col gap-6">
          <h2 id="share-campaigns" className="text-2xl font-semibold tracking-[-0.01em]">
            {t("campaigns")} · {view.campaigns.length}
          </h2>
          {view.campaigns.map((c) => (
            <article key={c.id} className="card flex flex-col gap-6 p-5 sm:p-8">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="rounded-full border border-violet/50 px-2.5 py-0.5 text-xs text-fg">{ta(`campaigns.labels.${c.label}`)}</span>
                    {c.platforms.map((p) => (
                      <span key={p} className="text-muted" title={ta(`platforms.${p}`)}>
                        <PlatformIcon platform={p} />
                      </span>
                    ))}
                  </p>
                  <h3 className="display mt-3 text-[clamp(28px,4vw,40px)]">{c.name}</h3>
                </div>
                <RateBox item={c} kind="campaign" onSave={onSave} />
              </div>
              <dl className="grid gap-4 text-[15px] sm:grid-cols-2">
                <div>
                  <dt className="eyebrow text-[10px]">{t("insight")}</dt>
                  <dd className="mt-1">{c.insight}</dd>
                </div>
                <div>
                  <dt className="eyebrow text-[10px]">{t("mechanic")}</dt>
                  <dd className="mt-1">{c.mechanic}</dd>
                </div>
                <div>
                  <dt className="eyebrow text-[10px]">{t("formats")}</dt>
                  <dd className="mt-1 text-muted">{c.formats.join(" · ")}</dd>
                </div>
                <div>
                  <dt className="eyebrow text-[10px]">{t("timeline")}</dt>
                  <dd className="mt-1 text-muted">{c.timeline}</dd>
                </div>
                {c.kpis.length ? (
                  <div>
                    <dt className="eyebrow text-[10px]">{t("kpis")}</dt>
                    <dd className="mt-1 text-muted">{c.kpis.join(" · ")}</dd>
                  </div>
                ) : null}
                {c.budget ? (
                  <div>
                    <dt className="eyebrow text-[10px]">{t("budget")}</dt>
                    <dd className="mt-1 font-mono text-sm">
                      {fmt(c.budget.small, c.budget.currency)} / {fmt(c.budget.medium, c.budget.currency)} / {fmt(c.budget.large, c.budget.currency)}
                    </dd>
                  </div>
                ) : null}
              </dl>

              <div className="border-t border-line pt-5">
                <p className="eyebrow">
                  {t("creators")} · {c.creators.length}
                </p>
                {c.creators.length === 0 ? (
                  <p className="mt-3 text-sm text-muted">{t("noCreators")}</p>
                ) : (
                  <ul className="mt-4 grid gap-3 md:grid-cols-2">
                    {c.creators.map((x) => (
                      <li key={x.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-bg/40 p-4">
                        <div>
                          <p className="font-medium">{x.name}</p>
                          <p className="text-sm text-subtle">
                            {ta(`creator.tiers.${x.tier}`)} · {x.niche}
                          </p>
                        </div>
                        <ul className="flex flex-wrap gap-2 text-sm">
                          {x.profiles.map((p) => (
                            <li key={p.url}>
                              <a href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 text-muted hover:text-fg">
                                <PlatformIcon platform={p.platform} />
                                {p.followers ? `${fmt(p.followers)} ${ta("creator.followers")}` : (p.handle ?? ta(`platforms.${p.platform}`))}
                              </a>
                            </li>
                          ))}
                        </ul>
                        <p className="text-sm text-muted">{x.whyFit}</p>
                        {x.rate ? (
                          <p className="text-sm">
                            <span className="text-subtle">{t("rate")}: </span>
                            {fmt(x.rate.min, x.rate.currency)} – {fmt(x.rate.max, x.rate.currency)}
                          </p>
                        ) : null}
                        <RateBox item={x} kind="creator" onSave={onSave} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          ))}
        </section>

        {view.results ? (
          <section aria-labelledby="share-results" className="flex flex-col gap-4">
            <h2 id="share-results" className="text-2xl font-semibold tracking-[-0.01em]">
              {t("results")}
            </h2>
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {(
                [
                  [t("totals.published"), String(view.results.totals.published)],
                  [t("totals.views"), fmt(view.results.totals.views)],
                  [t("totals.orders"), String(view.results.totals.orders)],
                  [t("totals.revenue"), fmt(view.results.totals.revenue, view.results.currency)],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="card px-4 py-3">
                  <dt className="eyebrow text-[10px]">{label}</dt>
                  <dd className="display mt-1 text-3xl">{value}</dd>
                </div>
              ))}
            </dl>
            {view.results.creators.length ? (
              <div className="card overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="border-b border-line text-subtle">
                    <tr>
                      <th scope="col" className="px-4 py-3 font-normal">{t("table.creator")}</th>
                      <th scope="col" className="px-4 py-3 font-normal">{t("table.campaign")}</th>
                      <th scope="col" className="px-4 py-3 text-right font-normal">{t("totals.views")}</th>
                      <th scope="col" className="px-4 py-3 text-right font-normal">{t("totals.orders")}</th>
                      <th scope="col" className="px-4 py-3 text-right font-normal">{t("totals.revenue")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {view.results.creators.map((r) => (
                      <tr key={`${r.creatorName}-${r.campaignName}`} className="border-b border-line last:border-0">
                        <th scope="row" className="px-4 py-3 font-medium">{r.creatorName}</th>
                        <td className="px-4 py-3 text-muted">{r.campaignName}</td>
                        <td className="px-4 py-3 text-right font-mono">{r.views === null ? "—" : fmt(r.views)}</td>
                        <td className="px-4 py-3 text-right font-mono">{r.orders ?? "—"}</td>
                        <td className="px-4 py-3 text-right font-mono">{r.revenue === null ? "—" : fmt(r.revenue, view.results!.currency)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </section>
        ) : null}

        <footer className="border-t border-line pt-6 text-sm text-subtle">
          {t("footer", { agency: view.agency.name, date: new Date(view.expiresAt).toLocaleDateString(locale) })}
        </footer>
      </main>
    </div>
  );
}
