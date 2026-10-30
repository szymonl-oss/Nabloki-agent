"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import type { Campaign, Creator, Platform, Vote } from "@/lib/agent/schemas";
import { CreatorCard } from "./CreatorCard";
import { PlatformIcon } from "./PlatformIcon";
import { ClientVoteBadge } from "./ClientVoteBadge";
import { VoteButtons } from "./VoteButtons";

const labelStyle = {
  safe: "border-success/30 bg-success/10 text-success",
  bold: "border-violet/40 bg-violet/15 text-[#c4b5fd]",
  sales: "border-coral/40 bg-coral/10 text-coral",
} as const;

function Detail({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="eyebrow text-[10px]">{title}</p>
      <div className="mt-1.5 text-pretty text-[15px] text-fg">{children}</div>
    </div>
  );
}

export function CampaignCard({
  campaign,
  creators,
  platformFilter,
  searching,
  disabled,
  onVoteCampaign,
  onVoteCreator,
  currentRound = 1,
}: {
  currentRound?: number;
  campaign: Campaign;
  creators: Creator[];
  platformFilter: Platform | null;
  searching: boolean;
  disabled: boolean;
  onVoteCampaign: (vote: Vote, reason: string | null) => void;
  onVoteCreator: (creatorId: string, vote: Vote, reason: string | null) => void;
}) {
  const t = useTranslations("app.campaigns");
  const tp = useTranslations("app.platforms");
  const locale = useLocale();
  const [open, setOpen] = useState(false);

  let money: (n: number) => string;
  try {
    const f = new Intl.NumberFormat(locale, { style: "currency", currency: campaign.budget.currency, maximumFractionDigits: 0 });
    money = (n) => f.format(n);
  } catch {
    money = (n) => `${n} ${campaign.budget.currency}`;
  }

  const shown = platformFilter ? creators.filter((c) => c.profiles.some((p) => p.platform === platformFilter)) : creators;

  return (
    <article
      className={`card overflow-hidden ${campaign.vote === "up" ? "!border-success/40" : campaign.vote === "down" ? "!border-coral/30" : ""}`}
      aria-labelledby={`campaign-${campaign.id}`}
    >
      <div className="grid gap-6 p-6 sm:p-8 lg:grid-cols-[1fr_auto]">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-full border px-2.5 py-0.5 text-xs font-medium ${labelStyle[campaign.label]}`}>
              {t(`labels.${campaign.label}`)}
            </span>
            <span className="text-xs text-subtle">{t("round", { round: campaign.round })}</span>
            {currentRound > 1 && campaign.round === currentRound ? (
              <span className="rounded-full bg-violet/20 px-2 py-0.5 text-[11px] font-medium text-[#c4b5fd]">{t("new")}</span>
            ) : null}
            <ClientVoteBadge feedback={campaign.clientFeedback} />
            <span className="flex gap-1.5 text-muted">
              {campaign.platforms.map((p) => (
                <span key={p} title={tp(p)}>
                  <PlatformIcon platform={p} size={15} />
                </span>
              ))}
            </span>
          </div>
          <h3 id={`campaign-${campaign.id}`} className="display mt-3 text-balance text-[clamp(26px,3vw,36px)]">
            {campaign.name}
          </h3>
          <p className="mt-3 max-w-3xl text-pretty text-muted">
            <span className="text-fg">{t("insight")}: </span>
            {campaign.insight}
          </p>
          <p className="mt-2 max-w-3xl text-pretty text-muted">
            <span className="text-fg">{t("mechanic")}: </span>
            {campaign.mechanic}
          </p>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="mt-4 text-sm text-muted underline decoration-white/20 underline-offset-4 hover:text-fg"
          >
            {open ? t("hide") : t("details")}
          </button>
        </div>
        <div className="lg:w-64">
          <VoteButtons vote={campaign.vote} reason={campaign.reason} onVote={onVoteCampaign} disabled={disabled} />
        </div>
      </div>

      <AnimatePresence initial={false}>
        {open ? (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="grid gap-6 border-t border-line px-6 py-6 sm:px-8 md:grid-cols-2">
              <Detail title={t("formats")}>{campaign.formats.join(" · ")}</Detail>
              <Detail title={t("creatorProfile")}>{campaign.creatorProfile}</Detail>
              <Detail title={t("hooks")}>
                <ul className="flex flex-col gap-1.5">
                  {campaign.hooks.map((h) => (
                    <li key={h} className="rounded-xl border border-line bg-bg/50 px-3 py-2">
                      {locale === "pl" ? `„${h}”` : `“${h}”`}
                    </li>
                  ))}
                </ul>
              </Detail>
              <Detail title={t("script")}>{campaign.scriptOutline}</Detail>
              <Detail title={t("kpis")}>
                <ul className="list-inside list-disc text-muted marker:text-violet">
                  {campaign.kpis.map((k) => (
                    <li key={k}>
                      <span className="text-fg">{k}</span>
                    </li>
                  ))}
                </ul>
              </Detail>
              <Detail title={t("budget")}>
                <div className="flex flex-wrap gap-2">
                  {(["small", "medium", "large"] as const).map((size) => (
                    <span key={size} className="rounded-xl border border-line bg-bg/50 px-3 py-2 font-mono text-sm">
                      {t(`budgetSizes.${size}`)} · {money(campaign.budget[size])}
                    </span>
                  ))}
                </div>
              </Detail>
              <Detail title={t("timeline")}>{campaign.timeline}</Detail>
              <Detail title={t("rationale")}>{campaign.rationale}</Detail>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>

      <div className="border-t border-line bg-white/[0.015] px-4 py-6 sm:px-8">
        <p className="eyebrow mb-4">
          {t("creators")} · {shown.length}
        </p>
        {shown.length ? (
          <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
            {shown.map((c) => (
              <CreatorCard key={c.id} creator={c} disabled={disabled} isNew={currentRound > 1 && c.round === currentRound} onVote={(v, r) => onVoteCreator(c.id, v, r)} />
            ))}
          </div>
        ) : null}
        {searching ? (
          <p className="mt-3 flex items-center gap-2 text-sm text-muted">
            <span className="size-2 animate-pulse rounded-full bg-violet" />
            {t("searching")}
          </p>
        ) : shown.length === 0 && !platformFilter ? (
          <p className="text-sm text-muted">{t("noCreators")}</p>
        ) : null}
      </div>
    </article>
  );
}
