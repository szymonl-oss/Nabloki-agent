"use client";

import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useMemo, useState } from "react";
import { isRunning, PLATFORMS, type Platform, type Run, type Vote } from "@/lib/agent/schemas";
import { buttonClass } from "@/components/ui/Button";
import { AgentLog } from "./AgentLog";
import { BrandCard } from "./BrandCard";
import { CampaignCard } from "./CampaignCard";
import { PlatformIcon } from "./PlatformIcon";
import { QuestionsPanel } from "./QuestionsPanel";
import type { RunControl } from "./useRun";

type RoundBody =
  | { mode: "more" }
  | { mode: "nothing_fits" }
  | { mode: "retry" }
  | { mode: "answers"; answers: { questionId: string; answer: string }[] }
  | { mode: "correction"; correction: string };

export function CampaignRoom({ ctl, onOpenDeals }: { ctl: RunControl; onOpenDeals: () => void }) {
  const t = useTranslations("app");
  const to = useTranslations("outreach");
  const { run, setRun, restartPolling } = ctl;
  const runId = run.id;
  const [filter, setFilter] = useState<Platform | null>(null);
  const reduce = useReducedMotion();
  // Campaigns on screen when the page opened appear at once; later ones slide in.
  const [seenIds] = useState(() => new Set(ctl.run.campaigns.map((c) => c.id)));
  const [actionError, setActionError] = useState<string | null>(null);

  const working = isRunning(run.status);

  const activeCampaigns = useMemo(() => run.campaigns.filter((c) => !c.archived), [run]);
  const activeCreators = useMemo(() => run.creators.filter((c) => !c.archived), [run]);
  const archivedCount = run.campaigns.filter((c) => c.archived).length;
  const likedCreators = activeCreators.filter((c) => c.vote === "up").length;
  const votes = useMemo(() => {
    const all = [...activeCampaigns, ...activeCreators];
    return { up: all.filter((x) => x.vote === "up").length, down: all.filter((x) => x.vote === "down").length };
  }, [activeCampaigns, activeCreators]);

  async function vote(kind: "campaign" | "creator", id: string, value: Vote, reason: string | null) {
    // Optimistic update, then take the server's version.
    setRun({
      ...run,
      campaigns: kind === "campaign" ? run.campaigns.map((c) => (c.id === id ? { ...c, vote: value, reason } : c)) : run.campaigns,
      creators: kind === "creator" ? run.creators.map((c) => (c.id === id ? { ...c, vote: value, reason } : c)) : run.creators,
    });
    const res = await fetch(`/api/runs/${runId}/feedback`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, id, vote: value, reason }),
    });
    if (res.ok) setRun((await res.json()) as Run);
  }

  async function round(body: RoundBody) {
    setActionError(null);
    const res = await fetch(`/api/runs/${runId}/rounds`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) {
      restartPolling((await res.json()) as Run);
      document.getElementById("preview-pane")?.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setActionError(data.error === "nothing_liked" ? t("actions.moreHint") : t("error.codes.unexpected"));
    }
  }


  const platformsInUse = PLATFORMS.filter((p) => activeCreators.some((c) => c.profiles.some((x) => x.platform === p)));

  return (
    <div className="flex flex-col gap-6">
      {run.demo ? (
        <p className="rounded-2xl border border-violet/30 bg-violet/10 px-4 py-3 text-sm text-[#d8ccff]">{t("demoBadge")}</p>
      ) : null}

      {run.outreach ? (
        <button
          type="button"
          onClick={onOpenDeals}
          className="flex items-center justify-between gap-4 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-left text-sm text-success hover:bg-success/15"
        >
          <span>
            {to("open")} · {to("board.stats.agreed")}: {run.outreach.deals.filter((d) => d.status === "agreed").length} ·{" "}
            {to("board.stats.needsYou")}: {run.outreach.deals.filter((d) => d.status === "needs_you").length}
          </span>
          <span aria-hidden>→</span>
        </button>
      ) : null}

      <AgentLog run={run} />

      {run.status === "error" ? (
        <div role="alert" className="flex flex-col gap-4 rounded-[var(--card-radius)] border border-coral/30 bg-coral/10 p-6 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-coral">{t(`error.codes.${run.error ?? "unexpected"}`)}</p>
          <button type="button" onClick={() => round({ mode: "retry" })} className={buttonClass("primary")}>
            {t("error.retry")}
          </button>
        </div>
      ) : null}

      {run.status === "questions" && run.questions ? (
        <QuestionsPanel questions={run.questions} onSubmit={(answers) => round({ mode: "answers", answers })} />
      ) : null}

      {run.brand ? (
        <BrandCard
          brand={run.brand}
          url={run.input.url}
          canCorrect={!working}
          onCorrect={(correction) => round({ mode: "correction", correction })}
        />
      ) : null}

      {activeCampaigns.length ? (
        <section aria-labelledby="campaigns-title" className="flex flex-col gap-5">
          <div className="flex flex-wrap items-end justify-between gap-4 pt-6">
            <div>
              <p className="eyebrow">{t("campaigns.eyebrow")}</p>
              <h2 id="campaigns-title" className="display mt-2 text-[clamp(30px,4vw,44px)]">
                {t("campaigns.round", { round: run.round })}
              </h2>
              {archivedCount ? <p className="mt-2 text-sm text-subtle">{t("campaigns.archived", { count: archivedCount })}</p> : null}
            </div>
            {platformsInUse.length > 1 ? (
              <div role="group" aria-label={t("filter.all")} className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={filter === null}
                  onClick={() => setFilter(null)}
                  className={`h-9 rounded-full border px-3 text-sm ${filter === null ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted hover:text-fg"}`}
                >
                  {t("filter.all")}
                </button>
                {platformsInUse.map((p) => (
                  <button
                    key={p}
                    type="button"
                    aria-pressed={filter === p}
                    aria-label={t(`platforms.${p}`)}
                    onClick={() => setFilter(filter === p ? null : p)}
                    className={`grid size-9 place-items-center rounded-full border ${filter === p ? "border-line-strong bg-white/10 text-fg" : "border-line text-muted hover:text-fg"}`}
                  >
                    <PlatformIcon platform={p} />
                  </button>
                ))}
              </div>
            ) : null}
          </div>

          {activeCampaigns.map((c) => (
            <motion.div
              key={c.id}
              layout={!reduce}
              initial={reduce || seenIds.has(c.id) ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
            >
              <CampaignCard
                currentRound={run.round}
                campaign={c}
                creators={activeCreators.filter((x) => x.campaignId === c.id)}
                platformFilter={filter}
                searching={working && c.creatorsWanted > 0}
                disabled={false}
                onVoteCampaign={(v, r) => vote("campaign", c.id, v, r)}
                onVoteCreator={(id, v, r) => vote("creator", id, v, r)}
              />
            </motion.div>
          ))}
        </section>
      ) : null}

      {run.status === "review" ? (
        <div className="sticky bottom-0 z-20 -mx-1 pb-4">
          <div className="flex items-center gap-3 rounded-3xl border border-line-strong bg-surface/90 p-2 shadow-[0_20px_60px_-20px_rgb(0_0_0/0.8)] backdrop-blur-xl sm:justify-between sm:p-3 sm:pl-6">
            <p className="hidden text-sm text-muted sm:block">
              {t("actions.summary", votes)}
              {actionError ? <span className="ml-3 text-coral">{actionError}</span> : null}
            </p>
            <div className="flex w-full flex-wrap gap-2 sm:w-auto sm:flex-nowrap">
              {/* Voting is optional: without likes the agent starts with the best fits. */}
              {likedCreators || activeCreators.length ? (
                <button
                  type="button"
                  onClick={onOpenDeals}
                  className={buttonClass("secondary", "h-11 basis-full px-3 text-sm leading-tight !border-success/50 !text-success sm:basis-auto sm:px-5")}
                >
                  {likedCreators ? to("handoff", { count: likedCreators }) : to("handoffBest")}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => round({ mode: "nothing_fits" })}
                className={buttonClass("secondary", "h-11 flex-1 px-3 text-sm leading-tight sm:flex-none sm:px-5")}
              >
                {t("actions.nothing")}
              </button>
              <button
                type="button"
                disabled={votes.up === 0}
                title={votes.up === 0 ? t("actions.moreHint") : undefined}
                onClick={() => round({ mode: "more" })}
                className={buttonClass("primary", "h-11 flex-1 px-3 text-sm leading-tight disabled:opacity-50 sm:flex-none sm:px-5")}
              >
                {t("actions.more")}
              </button>
            </div>
          </div>
          {actionError ? <p className="mt-2 text-center text-sm text-coral sm:hidden">{actionError}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
