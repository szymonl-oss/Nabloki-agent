"use client";

import type { ReactNode } from "react";
import { Logo } from "./Logo";

/** The shared look of "not found" and "something went wrong": calm, branded, always with a way on. */
export function ErrorScreen({ code, title, text, actions, framed = true }: { code: string; title: string; text: string; actions: ReactNode; framed?: boolean }) {
  return (
    <main className={`relative flex flex-col items-center justify-center px-4 text-center ${framed ? "min-h-dvh" : "min-h-[60vh] py-16"}`}>
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,rgb(139_92_246/0.18),transparent_65%)]" />
      {framed ? (
        <div className="mb-10">
          <Logo />
        </div>
      ) : null}
      <p className="eyebrow">{code}</p>
      <h1 className="display mt-4 max-w-xl text-[clamp(32px,5vw,52px)]">{title}</h1>
      <p className="mt-4 max-w-md text-pretty text-muted">{text}</p>
      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">{actions}</div>
    </main>
  );
}
