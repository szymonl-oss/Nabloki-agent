"use client";

import type { ReactNode } from "react";
import { TALK_EVENT } from "./WaitlistForm";

/**
 * "Book a call": scrolls to the form and presets who's asking (brand or agency).
 * A plain link to #demo, so it works before the page's scripts load too.
 */
export function TalkButton({ kind, className, children, onClick }: { kind?: "brand" | "agency"; className?: string; children: ReactNode; onClick?: () => void }) {
  return (
    <a
      href="#demo"
      className={className}
      onClick={() => {
        if (kind) window.dispatchEvent(new CustomEvent(TALK_EVENT, { detail: { kind } }));
        onClick?.();
      }}
    >
      {children}
    </a>
  );
}
