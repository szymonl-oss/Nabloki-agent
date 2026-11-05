"use client";

import { NewClientDialog, openNewClient } from "./NewClientDialog";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState, type ReactNode } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";
import { MenuIcon, PlusIcon, SettingsIcon, XIcon } from "@/components/ui/icons";
import { signInAgainUrl, useMe } from "@/components/auth/useMe";
import { SessionGuard } from "./SessionGuard";
import { CONTACT_EMAIL } from "@/lib/contact";
import { ToastProvider } from "@/components/ui/Toast";
import { AgencyProvider, useAgency } from "./AgencyContext";
import { CommandPalette } from "./CommandPalette";

/** A campaign page (/app/<runId>…) uses the whole width for chat + preview; the welcome steps stay focused too. */
const isRunPage = (path: string) => /^\/app\/(?!c\/|team$|admin$|collabs$|calendar$|billing$|rates$|inbox$|payments$|welcome$|creators(\/|$))[^/]+/.test(path);

const MORE = ["inbox", "collabs", "calendar", "payments", "rates"] as const;

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const t = useTranslations("agency.nav");
  const ta = useTranslations("auth.account");
  const locale = useLocale();
  const pathname = usePathname();
  const me = useMe();
  const { workspace, clients, access, role } = useAgency();
  // A company with one brand: no list, its page is "Campaigns". With several brands, a list of brands.
  const brand = workspace?.kind === "brand";
  const multi = brand && (clients?.length ?? 0) > 1;
  const own = brand && !multi ? clients?.[0] : undefined;
  const decisions = (clients ?? []).reduce((n, c) => n + c.needsYou, 0);

  async function logout() {
    // Even if the request fails, the person asked to leave: the sign-in page checks the session again.
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.replace(`/${locale}/login`);
  }

  const item = (href: string, active: boolean) =>
    `flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-sm transition-colors ${active ? "bg-white/[0.07] text-fg" : "text-muted hover:bg-white/[0.04] hover:text-fg"}`;

  return (
    <nav aria-label={t("label")} className="flex h-full flex-col gap-6 overflow-y-auto p-4">
      <div className="px-3">
        <p className="eyebrow text-[10px]">{t(brand ? "brand" : "agency")}</p>
        <p className="mt-1 truncate font-medium">{workspace?.name ?? "…"}</p>
      </div>

      {/* The daily places: Today (with what waits), Campaigns, Creators; the rest under "More". Settings sit with the account below. */}
      <div className="flex flex-col gap-1">
        <Link href="/app" onClick={onNavigate} className={item("/app", pathname === "/app" || pathname === "/app/inbox")} aria-current={pathname === "/app" ? "page" : undefined}>
          <span>{t("dashboard")}</span>
          {decisions ? <span className="rounded-full bg-coral/15 px-1.5 text-[11px] font-medium text-coral" title={t("needsYou")}>{decisions}</span> : null}
        </Link>
        {own ? (
          <Link href={`/app/c/${own.id}`} onClick={onNavigate} className={item(`/app/c/${own.id}`, pathname === `/app/c/${own.id}`)} aria-current={pathname === `/app/c/${own.id}` ? "page" : undefined}>
            {t("campaigns")}
          </Link>
        ) : null}
        <Link href="/app/creators" onClick={onNavigate} className={item("/app/creators", pathname.startsWith("/app/creators"))} aria-current={pathname.startsWith("/app/creators") ? "page" : undefined}>
          {t("creators")}
        </Link>
        <details className="group" open={MORE.some((k) => pathname.startsWith(`/app/${k}`)) || undefined}>
          <summary className="flex cursor-pointer list-none items-center justify-between rounded-xl px-3 py-2 text-sm text-muted hover:bg-white/[0.04] hover:text-fg">
            {t("more")}
            <span className="text-xs transition-transform group-open:rotate-90" aria-hidden>
              ›
            </span>
          </summary>
          <div className="mt-1 flex flex-col gap-1 pl-2">
            {MORE.map((k) => {
              const href = `/app/${k}`;
              const active = pathname.startsWith(href);
              return (
                <Link key={k} href={href} onClick={onNavigate} className={item(href, active)} aria-current={active ? "page" : undefined}>
                  {t(k === "inbox" ? "inboxList" : k)}
                </Link>
              );
            })}
          </div>
        </details>
      </div>

      {brand && !multi ? null : (
      <div className="flex flex-col gap-1">
        <div className="flex items-center justify-between px-3">
          <p className="eyebrow text-[10px]">{t(brand ? "brands" : "clients")}</p>
          <button
            type="button"
            onClick={() => {
              onNavigate?.();
              openNewClient();
            }}
            aria-label={t(brand ? "newBrand" : "newClient")}
            title={t(brand ? "newBrand" : "newClient")}
            className="grid size-7 place-items-center rounded-full text-muted hover:bg-white/5 hover:text-fg"
          >
            <PlusIcon width={15} height={15} />
          </button>
        </div>
        {clients === null ? (
          <div className="mx-3 h-16 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : clients.length === 0 ? (
          <p className="px-3 text-sm text-subtle">{t("noClients")}</p>
        ) : (
          <ul className="flex flex-col gap-0.5">
            {clients.map((c) => {
              const href = `/app/c/${c.id}`;
              const active = pathname === href;
              return (
                <li key={c.id}>
                  <Link href={href} onClick={onNavigate} className={item(href, active)} aria-current={active ? "page" : undefined}>
                    <span className="truncate">{c.name}</span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {c.working ? <span className="size-1.5 animate-pulse rounded-full bg-success" title={t("working")} /> : null}
                      {c.needsYou ? (
                        <span className="rounded-full bg-coral/15 px-1.5 text-[11px] font-medium text-coral" title={t("needsYou")}>
                          {c.needsYou}
                        </span>
                      ) : null}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      )}

      <div className="mt-auto flex flex-col gap-1 border-t border-line pt-4">
        <Link href="/app/team" onClick={onNavigate} className={item("/app/team", pathname === "/app/team")} aria-current={pathname === "/app/team" ? "page" : undefined}>
          <span className="flex items-center gap-2">
            <SettingsIcon width={16} height={16} />
            {t("settings")}
          </span>
        </Link>
        {access?.enabled && role === "owner" ? (
          <Link href="/app/billing" onClick={onNavigate} className={item("/app/billing", pathname === "/app/billing")}>
            {t("billing")}
          </Link>
        ) : null}
        {me?.role === "admin" ? (
          <Link href="/app/admin" onClick={onNavigate} className={item("/app/admin", pathname === "/app/admin")}>
            {ta("admin")}
          </Link>
        ) : null}
        <a href={`/${locale}`} target="_blank" rel="noopener noreferrer" className={item("", false)}>
          {t("website")} <span aria-hidden className="text-subtle">↗</span>
        </a>
        <div className="px-3 pt-2">
          <button type="button" onClick={logout} title={me ? ta("signedInAs", { email: me.email }) : undefined} className="text-sm text-muted hover:text-fg">
            {ta("logout")}
          </button>
        </div>
      </div>
    </nav>
  );
}

/** The owner still has to confirm their email (open sign-up): nothing goes out until then. */
function VerifyBanner() {
  const t = useTranslations("agency.verify");
  const locale = useLocale();
  const [state, setState] = useState<"idle" | "sent" | "error">("idle");
  async function resend() {
    const res = await fetch("/api/auth/verify/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locale, ui: locale }) }).catch(() => null);
    setState(res?.ok ? "sent" : "error");
  }
  return (
    <div className="border-b border-violet/40 bg-violet/10 px-4 py-2.5 text-center text-sm text-[#d8ccff] print:hidden" role="status">
      {t("banner")}{" "}
      {state === "sent" ? (
        <span className="font-medium">{t("sent")}</span>
      ) : (
        <button type="button" onClick={resend} className="font-medium underline underline-offset-4">
          {t(state === "error" ? "retry" : "resend")}
        </button>
      )}
    </div>
  );
}

/** Trial ending, payment failed or read-only: shown above every page until it's sorted. */
function BillingBanner() {
  const t = useTranslations("agency.billing.banner");
  const { access, role } = useAgency();
  if (access?.reason === "unverified") return <VerifyBanner />;
  if (access?.reason === "suspended") {
    return (
      <div className="border-b border-coral/40 bg-coral/10 px-4 py-2.5 text-center text-sm text-coral print:hidden" role="status">
        {t("suspended")}{" "}
        <a href={`mailto:${CONTACT_EMAIL}`} className="font-medium underline underline-offset-4">
          {t("contact")}
        </a>
      </div>
    );
  }
  if (!access?.enabled || !access.reason || (access.reason === "trial" && (access.daysLeft ?? 99) > 5)) return null;
  const tone = access.readOnly ? "border-coral/40 bg-coral/10 text-coral" : "border-violet/40 bg-violet/10 text-[#d8ccff]";
  return (
    <div className={`border-b px-4 py-2.5 text-center text-sm print:hidden ${tone}`} role="status">
      {t(access.readOnly ? "readOnly" : access.reason, { days: access.daysLeft ?? 0 })}{" "}
      {role === "owner" ? (
        <Link href="/app/billing" className="font-medium underline underline-offset-4">
          {t("cta")}
        </Link>
      ) : (
        t("askOwner")
      )}
    </div>
  );
}

function Shell({ children }: { children: ReactNode }) {
  const t = useTranslations("agency.nav");
  const locale = useLocale();
  const pathname = usePathname();
  const me = useMe();
  const reduced = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [overlay, setOverlay] = useState<"palette" | "help" | null>(null);
  const wide = !isRunPage(pathname);

  // Signed out (cookie removed, session ended): sign in again and come back to this exact place.
  useEffect(() => {
    if (me === null) window.location.replace(signInAgainUrl(locale));
  }, [me, locale]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <header className="sticky top-0 z-40 h-16 border-b border-line bg-bg/80 px-4 backdrop-blur-xl print:hidden">
        <div className="flex h-full items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOpen(true)}
              aria-label={t("open")}
              aria-expanded={open}
              className={`grid size-9 place-items-center rounded-full border border-line text-muted hover:text-fg ${wide ? "lg:hidden" : ""}`}
            >
              <MenuIcon width={18} height={18} />
            </button>
            {/* Inside the app the logo is "home" = Today, never the marketing site. */}
            <Link href="/app" aria-label={t("home")}>
              <Logo />
            </Link>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setOverlay("palette")}
              className="flex h-9 items-center gap-2 rounded-full border border-line px-3 text-sm text-subtle transition-colors hover:border-line-strong hover:text-fg"
            >
              {t("search")}
              <kbd className="hidden rounded border border-line px-1.5 font-mono text-[11px] sm:inline">⌘K</kbd>
            </button>
            {/* With the sidebar on screen this link would repeat "Today"; it's the way back from a campaign. */}
            <Link href="/app" className={`hidden truncate text-sm text-subtle hover:text-fg ${wide ? "" : "sm:inline"}`}>
              {t("dashboard")}
            </Link>
          </div>
        </div>
      </header>
      <SessionGuard />
      <NewClientDialog />
      <CommandPalette open={overlay} onOpenChange={setOverlay} />
      <BillingBanner />

      <div className="flex">
        {wide ? (
          <aside className="sticky top-16 hidden h-[calc(100dvh-4rem)] w-64 shrink-0 border-r border-line lg:block">
            <Sidebar />
          </aside>
        ) : null}
        <main className="relative min-w-0 flex-1">
          <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,rgb(139_92_246/0.16),transparent_65%)] print:hidden" />
          {children}
        </main>
      </div>

      <AnimatePresence>
        {open ? (
          <div className="fixed inset-0 z-50">
            <motion.button
              type="button"
              aria-label={t("close")}
              onClick={() => setOpen(false)}
              className="absolute inset-0 bg-black/60"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            />
            <motion.aside
              role="dialog"
              aria-modal="true"
              aria-label={t("label")}
              className="absolute inset-y-0 left-0 w-[min(300px,86vw)] border-r border-line bg-surface"
              initial={{ x: reduced ? 0 : -320 }}
              animate={{ x: 0 }}
              exit={{ x: reduced ? 0 : -320 }}
              transition={{ duration: reduced ? 0 : 0.22, ease: "easeOut" }}
            >
              <button type="button" onClick={() => setOpen(false)} aria-label={t("close")} className="absolute top-4 right-4 grid size-8 place-items-center rounded-full text-muted hover:text-fg">
                <XIcon width={16} height={16} />
              </button>
              <Sidebar onNavigate={() => setOpen(false)} />
            </motion.aside>
          </div>
        ) : null}
      </AnimatePresence>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <AgencyProvider>
      <ToastProvider>
        <Shell>{children}</Shell>
      </ToastProvider>
    </AgencyProvider>
  );
}
