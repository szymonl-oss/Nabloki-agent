"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isRunning, type Run } from "@/lib/agent/schemas";

const POLL_MS = 2000;

/** Loads a run and keeps polling while `pollWhile` says so (by default: while the agent works). */
export function useRun(runId: string, pollWhile: (run: Run) => boolean = (r) => isRunning(r.status)) {
  const [run, setRun] = useState<Run | null>(null);
  const [notFound, setNotFound] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shouldPoll = useRef(pollWhile);
  useEffect(() => {
    shouldPoll.current = pollWhile;
  });

  const load = useCallback(async () => {
    try {
      const res = await fetch(`/api/runs/${runId}`, { cache: "no-store" });
      if (res.status === 404) {
        setNotFound(true);
        return null;
      }
      if (!res.ok) return null;
      const data = (await res.json()) as Run;
      setRun(data);
      return data;
    } catch {
      return null;
    }
  }, [runId]);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      const data = await load();
      if (cancelled) return;
      // Keep polling while working, or retry quietly after a network hiccup.
      if (!data || shouldPoll.current(data)) timer.current = setTimeout(tick, POLL_MS);
    };
    tick();
    return () => {
      cancelled = true;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  /** Use after an action that starts agent work: replace state and resume polling. */
  const restartPolling = useCallback(
    (next: Run) => {
      setRun(next);
      if (timer.current) clearTimeout(timer.current);
      const tick = async () => {
        const data = await load();
        if (!data || shouldPoll.current(data)) timer.current = setTimeout(tick, POLL_MS);
      };
      timer.current = setTimeout(tick, POLL_MS);
    },
    [load],
  );

  return { run, setRun, notFound, restartPolling };
}
