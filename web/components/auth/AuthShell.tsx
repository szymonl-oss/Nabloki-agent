import type { ReactNode } from "react";
import { Link } from "@/i18n/navigation";
import { LangSwitch } from "@/components/sections/Nav";
import { Logo } from "@/components/ui/Logo";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh flex-col px-4">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[560px] bg-[radial-gradient(ellipse_at_top,rgb(139_92_246/0.28),transparent_65%)]" />
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between">
        <Link href="/" aria-label="Nabloki">
          <Logo />
        </Link>
        <LangSwitch />
      </header>
      <main className="flex flex-1 items-start justify-center pt-10 pb-20 sm:pt-20">
        <div className="w-full max-w-md">
          <h1 className="display text-center text-[clamp(36px,6vw,52px)]">{title}</h1>
          {subtitle ? <p className="mx-auto mt-4 max-w-sm text-pretty text-center text-muted">{subtitle}</p> : null}
          <div className="card mt-8 p-6 sm:p-8">{children}</div>
        </div>
      </main>
    </div>
  );
}

export const authField =
  "h-12 w-full rounded-xl border border-line-strong bg-bg/70 px-4 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";
