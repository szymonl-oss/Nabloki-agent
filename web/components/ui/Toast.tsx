"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { CheckIcon } from "./icons";

type Toast = { id: number; text: string; tone: "ok" | "error" };

const ToastCtx = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});

const SHOW_MS = 2600;

/** Short confirmations ("Link copied", "Sent") in one place at the bottom of the screen. */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const reduce = useReducedMotion();

  const show = useCallback((text: string, tone: Toast["tone"] = "ok") => {
    const id = ++next.current;
    setToasts((list) => [...list.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((list) => list.filter((x) => x.id !== id)), SHOW_MS);
  }, []);

  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4 pb-[env(safe-area-inset-bottom)]">
        <AnimatePresence>
          {toasts.map((x) => (
            <motion.p
              key={x.id}
              role="status"
              initial={reduce ? false : { opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
              className={`flex items-center gap-2 rounded-full border px-4 py-2 text-sm shadow-[0_12px_40px_-12px_rgb(0_0_0/0.8)] backdrop-blur-xl ${x.tone === "ok" ? "border-line-strong bg-surface-2/95 text-fg" : "border-coral/40 bg-surface-2/95 text-coral"}`}
            >
              {x.tone === "ok" ? <CheckIcon width={14} height={14} className="text-success" /> : null}
              {x.text}
            </motion.p>
          ))}
        </AnimatePresence>
      </div>
    </ToastCtx.Provider>
  );
}

export const useToast = () => useContext(ToastCtx);
