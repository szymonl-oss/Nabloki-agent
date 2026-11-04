"use client";

import { useLocale, useTranslations } from "next-intl";
import type { Creator, Vote } from "@/lib/agent/schemas";
import { PlatformIcon } from "./PlatformIcon";
import { ClientVoteBadge } from "./ClientVoteBadge";
import { VoteButtons } from "./VoteButtons";

function FitRing({ score }: { score: number }) {
  const r = 18;
  const c = 2 * Math.PI * r;
  return (
    <svg width="48" height="48" viewBox="0 0 48 48" className="shrink-0" role="img" aria-label={`${score}/100`}>
      <circle cx="24" cy="24" r={r} fill="none" stroke="rgb(255 255 255 / 0.1)" strokeWidth="4" />
      <circle
        cx="24"
        cy="24"
        r={r}
        fill="none"
        stroke="url(#fit-gradient)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${(score / 100) * c} ${c}`}
        transform="rotate(-90 24 24)"
      />
      <defs>
        <linearGradient id="fit-gradient" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b5cf6" />
          <stop offset="1" stopColor="#ff7a59" />
        </linearGradient>
      </defs>
      <text x="24" y="28" textAnchor="middle" className="fill-fg text-[12px] font-semibold">
        {score}
      </text>
    </svg>
  );
}

export function CreatorCard({
  creator,
  onVote,
  disabled,
  isNew = false,
}: {
  creator: Creator;
  onVote: (vote: Vote, reason: string | null) => void;
  disabled: boolean;
  /** Found in the latest round: marked so the agency sees what changed. */
  isNew?: boolean;
}) {
  const t = useTranslations("app.creator");
  const tp = useTranslations("app.platforms");
  const locale = useLocale();
  const compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  const money = (currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 });

  const badge =
    creator.metricsSource === "youtube_api" || creator.metricsSource === "social_api"
      ? { text: t(creator.metricsSource === "social_api" ? "verifiedSocial" : "verified"), cls: "border-success/30 bg-success/10 text-success" }
      : creator.metricsSource === "demo"
        ? { text: t("demo"), cls: "border-violet/30 bg-violet/10 text-violet" }
        : { text: t("estimate"), cls: "border-line-strong bg-white/[0.04] text-muted" };

  let rate: string | null = null;
  if (creator.estimatedRate) {
    try {
      const f = money(creator.estimatedRate.currency);
      rate = `${f.format(creator.estimatedRate.min)} – ${f.format(creator.estimatedRate.max)}`;
    } catch {
      rate = `${creator.estimatedRate.min}–${creator.estimatedRate.max} ${creator.estimatedRate.currency}`;
    }
  }

  return (
    <article
      className={`flex h-full flex-col gap-4 rounded-2xl border bg-bg/50 p-5 transition-colors ${
        creator.vote === "up" ? "border-success/40" : creator.vote === "down" ? "border-coral/30 opacity-70" : isNew ? "border-violet/40" : "border-line"
      }`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.01em]">
            <span className="truncate">{creator.name}</span>
            {isNew ? <span className="shrink-0 rounded-full bg-violet/20 px-2 py-0.5 text-[11px] font-medium text-[#c4b5fd]">{t("new")}</span> : null}
          </h4>
          <p className="mt-0.5 text-sm text-muted">
            {t(`tiers.${creator.tier}`)} · {creator.niche}
            {creator.country ? ` · ${creator.country}` : ""}
          </p>
        </div>
        <FitRing score={creator.fitScore} />
      </header>

      <ul className="flex flex-col gap-2.5">
        {creator.profiles.map((p) => (
          <li key={p.url} className="flex min-w-0 items-start gap-2.5 text-sm">
            <span className="mt-0.5 shrink-0 text-muted">
              <PlatformIcon platform={p.platform} />
            </span>
            <div className="min-w-0">
              <a href={p.url} target="_blank" rel="noreferrer" className="flex min-w-0 items-center gap-1.5 text-fg hover:text-violet">
                <span className="truncate">{p.handle ?? tp(p.platform)}</span>
                {p.verified ? (
                  <span className="shrink-0 text-success" aria-label={t("verified")}>
                    ✓
                  </span>
                ) : null}
              </a>
              <p className="text-xs text-muted">
                {p.followers !== null ? `${compact.format(p.followers)} ${t("followers")}` : "—"}
                {p.avgViews !== null ? ` · ${compact.format(p.avgViews)} ${t("avgViews")}` : ""}
                {typeof p.engagementRate === "number" ? ` · ${t("engagement", { value: (p.engagementRate * 100).toLocaleString(locale, { maximumFractionDigits: 1 }) })}` : ""}
                {p.lastPostAt ? ` · ${t("lastPost", { date: new Date(p.lastPostAt).toLocaleDateString(locale, { day: "numeric", month: "short" }) })}` : ""}
              </p>
            </div>
          </li>
        ))}
      </ul>

      <span className={`self-start rounded-full border px-2.5 py-0.5 text-[11px] ${badge.cls}`}>{badge.text}</span>

      <div>
        <p className="eyebrow text-[10px]">{t("whyFit")}</p>
        <p className="mt-1 text-pretty text-[15px]">{creator.whyFit}</p>
      </div>

      {creator.evidence.length ? (
        <div>
          <p className="eyebrow text-[10px]">{t("evidence")}</p>
          <ul className="mt-1 flex flex-col gap-1 text-sm">
            {creator.evidence.slice(0, 3).map((e) => (
              <li key={e.url} className="min-w-0">
                <a href={e.url} target="_blank" rel="noreferrer" className="block truncate text-muted underline decoration-white/20 underline-offset-4 hover:text-fg">
                  {e.description || e.url}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mt-auto flex flex-wrap gap-x-6 gap-y-2 text-sm">
        {rate ? (
          <p>
            <span className="text-subtle">{t("rate")}: </span>
            {rate}
          </p>
        ) : null}
        {creator.risks.length ? (
          <p className="text-coral">
            <span className="text-subtle">{t("risks")}: </span>
            {creator.risks.join("; ")}
          </p>
        ) : null}
      </div>

      <ClientVoteBadge feedback={creator.clientFeedback} />
      <VoteButtons vote={creator.vote} reason={creator.reason} onVote={onVote} disabled={disabled} size="sm" />
    </article>
  );
}
