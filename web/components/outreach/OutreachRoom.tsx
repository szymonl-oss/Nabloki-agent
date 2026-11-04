"use client";

import { useCallback, useEffect } from "react";
import type { Run } from "@/lib/agent/schemas";
import type { OutreachSettings } from "@/lib/outreach/schemas";
import type { RunControl } from "@/components/app/useRun";
import { OutreachBoard } from "./OutreachBoard";
import { OutreachSetup } from "./OutreachSetup";

const NUDGE_MS = 5000;
export const outreachActive = (r: Run) => Boolean(r.outreach && !r.outreach.paused);

export function OutreachRoom({ ctl, clientSettings, clientApproval = false }: { ctl: RunControl; clientSettings?: OutreachSettings | null; clientApproval?: boolean }) {
  const { run, restartPolling } = ctl;
  const runId = run.id;
  const isActive = outreachActive(run);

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

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" }).catch(() => null);
    if (res?.ok) restartPolling((await res.json()) as Run);
  }, [runId, restartPolling]);

  if (run.outreach) return <OutreachBoard run={run} act={act} refresh={refresh} />;
  return <OutreachSetup run={run} defaults={clientSettings} clientApproval={clientApproval} onStarted={restartPolling} />;
}
