"use client";

import { useTranslations } from "next-intl";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

/** `more`: a pack across campaigns (e.g. invoices marked paid) is undone together. */
type Pending = { runId: string; token: string; more?: { runId: string; token: string }[]; label: string; until: number; onUndone: () => void };

const UndoCtx = createContext<(p: Omit<Pending, "until">) => void>(() => {});
const WINDOW_MS = 10_000;

/**
 * After a decision, a bar with "Undo" for a few seconds: the email waits that long before
 * it's sent, so a slip of the finger costs nothing and nobody needs "Are you sure?" dialogs.
 */
export function UndoProvider({ children }: { children: ReactNode }) {
  const t = useTranslations("decisions.undo");
  const [pending, setPending] = useState<Pending | null>(null);
  const [left, setLeft] = useState(0);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const offer = useCallback((p: Omit<Pending, "until">) => setPending({ ...p, until: Date.now() + WINDOW_MS }), []);

  useEffect(() => {
    if (!pending) return;
    const tick = () => {
      const ms = pending.until - Date.now();
      if (ms <= 0) setPending(null);
      else setLeft(Math.ceil(ms / 1000));
    };
    tick();
    timer.current = setInterval(tick, 250);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [pending]);

  async function undo() {
    if (!pending) return;
    const p = pending;
    setPending(null);
    let restored = 0;
    let failed = false;
    for (const x of [{ runId: p.runId, token: p.token }, ...(p.more ?? [])]) {
      const res = await fetch(`/api/runs/${x.runId}/undo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: x.token }) }).catch(() => null);
      const r = res?.ok ? ((await res.json()) as { restored: number; tooLate: number }) : null;
      if (r) restored += r.restored;
      if (!r || r.tooLate) failed = true;
    }
    setFlash(restored && !failed ? t("undone") : t("tooLate"));
    p.onUndone();
  }

  const [flash, setFlash] = useState<string | null>(null);
  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 2600);
    return () => clearTimeout(id);
  }, [flash]);

  return (
    <UndoCtx.Provider value={offer}>
      {children}
      {pending || flash ? (
        <div role="status" aria-live="polite" className="fixed inset-x-0 bottom-4 z-[75] flex justify-center px-4 pb-[env(safe-area-inset-bottom)]">
          <div className="flex items-center gap-4 rounded-full border border-line-strong bg-surface-2/95 py-2 pr-2 pl-4 text-sm shadow-[0_12px_40px_-12px_rgb(0_0_0/0.8)] backdrop-blur-xl">
            {pending ? (
              <>
                <span>
                  {pending.label} · <span className="text-subtle">{t("left", { s: left })}</span>
                </span>
                <button type="button" onClick={undo} className="rounded-full bg-fg px-4 py-1.5 font-medium text-bg">
                  {t("action")}
                </button>
              </>
            ) : (
              <span className="py-1.5 pr-2">{flash}</span>
            )}
          </div>
        </div>
      ) : null}
    </UndoCtx.Provider>
  );
}

export const useUndo = () => useContext(UndoCtx);
