"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect } from "react";
import { Link } from "@/i18n/navigation";
import type { Run } from "@/lib/agent/schemas";
import { useRun } from "@/components/app/useRun";
import { buttonClass } from "@/components/ui/Button";
import { OutreachBoard } from "./OutreachBoard";
import { OutreachSetup } from "./OutreachSetup";

const NUDGE_MS = 5000;
const active = (r: Run) => Boolean(r.outreach && !r.outreach.paused);

export function OutreachRoom({ runId }: { runId: string }) {
  const t = useTranslations("outreach");
  const { run, notFound, restartPolling } = useRun(runId, active);
  const isActive = run ? active(run) : false;

  // An open page nudges the negotiator, so it also works on hosts without a background timer.
  useEffect(() => {
    if (!isActive) return;
    const nudge = () => fetch(`/api/runs/${runId}/outreach/tick`, { method: "POST" }).catch(() => {});
    nudge();
    const id = setInterval(nudge, NUDGE_MS);
    return () => clearInterval(id);
  }, [isActive, runId]);

  const act = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(`/api/runs/${runId}/outreach/actions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      // Restart polling too: resuming after a pause, for example, needs live updates again.
      if (res.ok) restartPolling((await res.json()) as Run);
    },
    [runId, restartPolling],
  );

  if (notFound) return <p className="py-32 text-center text-muted">{t("board.deals.empty")}</p>;
  if (!run) return <div className="mx-auto h-40 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6 pb-24">
      <Link href={`/app/${runId}`} className="self-start text-sm text-muted hover:text-fg">
        ← {t("backToPlan")}
      </Link>
      {run.outreach ? (
        <OutreachBoard run={run} act={act} />
      ) : run.brand ? (
        <OutreachSetup run={run} onStarted={restartPolling} />
      ) : (
        <Link href={`/app/${runId}`} className={buttonClass("secondary", "self-start")}>
          {t("backToPlan")}
        </Link>
      )}
    </div>
  );
}
