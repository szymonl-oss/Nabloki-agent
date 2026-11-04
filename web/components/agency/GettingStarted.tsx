"use client";

import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { CheckIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";

const ITEMS = ["brand", "client", "mailbox", "campaign", "share", "team"] as const;
/** A brand has no client page or agency look to set up: its own campaign, mailbox and team. */
const BRAND_ITEMS = ["campaign", "mailbox", "team"] as const;

/** First steps for a new account, ticked off from what it has actually done. */
export function GettingStarted() {
  const t = useTranslations("agency.gettingStarted");
  const { onboarding, role, clients, reload, workspace } = useAgency();
  if (!onboarding || role !== "owner" || onboarding.hidden) return null;
  const brand = workspace?.kind === "brand";
  const items: readonly (typeof ITEMS)[number][] = brand ? BRAND_ITEMS : ITEMS;
  const hint = (k: (typeof ITEMS)[number]) => (brand && k !== "campaign" ? t(`brandHints.${k as "mailbox" | "team"}`) : t(`items.${k}.hint`));
  const done = items.filter((k) => onboarding[k]).length;
  if (done === items.length) return null;

  const firstClient = clients?.[0];
  const href: Record<(typeof ITEMS)[number], string> = {
    brand: "/app/team",
    client: "/app?new=1",
    mailbox: firstClient ? `/app/c/${firstClient.id}` : "/app/team",
    campaign: firstClient ? `/app/c/${firstClient.id}` : "/app?new=1",
    share: firstClient?.lastRun ? `/app/${firstClient.lastRun.id}?tab=client` : firstClient ? `/app/c/${firstClient.id}` : "/app?new=1",
    team: "/app/team",
  };

  async function hide() {
    await fetch("/api/workspaces/current", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hideChecklist: true }),
    });
    reload();
  }

  return (
    <section aria-labelledby="getting-started" className="card flex flex-col gap-4 p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="getting-started" className="text-lg font-semibold tracking-[-0.01em]">
            {t("title")}
          </h2>
          <p className="mt-1 text-sm text-muted">{t("progress", { done, total: items.length })}</p>
        </div>
        <button type="button" onClick={hide} className="text-sm text-subtle hover:text-fg">
          {t("hide")}
        </button>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-white/10" aria-hidden>
        <div className="h-full rounded-full bg-[image:var(--accent-gradient)] transition-[width] duration-700" style={{ width: `${(done / items.length) * 100}%` }} />
      </div>
      <ol className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((k) => {
          const ok = onboarding[k];
          return (
            <li key={k}>
              <Link
                href={href[k]}
                className={`flex h-full items-start gap-3 rounded-2xl border px-4 py-3 text-sm transition-colors ${ok ? "border-success/30 bg-success/5 text-muted" : "border-line hover:border-line-strong"}`}
              >
                <span className={`mt-0.5 grid size-5 shrink-0 place-items-center rounded-full ${ok ? "bg-success/20 text-success" : "border border-line-strong"}`} aria-hidden>
                  {ok ? <CheckIcon width={12} height={12} /> : null}
                </span>
                <span>
                  <span className={`block font-medium ${ok ? "line-through decoration-white/20" : "text-fg"}`}>{t(`items.${k}.title`)}</span>
                  <span className="mt-0.5 block text-xs text-subtle">{hint(k)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
