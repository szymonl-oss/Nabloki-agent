"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { freshClientFeedback, isRunning, type Run } from "@/lib/agent/schemas";
import { CampaignRoom } from "@/components/app/CampaignRoom";
import { useRun, type RunControl } from "@/components/app/useRun";
import { OutreachRoom, outreachActive } from "@/components/outreach/OutreachRoom";
import { ResultsRoom } from "@/components/results/ResultsRoom";
import { buttonClass } from "@/components/ui/Button";
import { useAgency } from "./AgencyContext";
import { ChatPanel } from "./ChatPanel";
import { ClientTab } from "./ClientTab";

const TABS = ["plan", "deals", "results", "client"] as const;
type Tab = (typeof TABS)[number];

/** After a chat message the agent may start work a moment later: keep polling meanwhile. */
const GRACE_MS = 15000;

export function RunWorkspace({ runId }: { runId: string }) {
  const t = useTranslations("agency.workspace");
  const ta = useTranslations("app");
  const params = useSearchParams();
  const { clients } = useAgency();
  const grace = useRef(0);
  const pollWhile = useCallback((r: Run) => {
    if (r.chatBusy) grace.current = Date.now() + GRACE_MS;
    return isRunning(r.status) || Boolean(r.chatBusy) || outreachActive(r) || Date.now() < grace.current;
  }, []);
  const { run, setRun, notFound, restartPolling } = useRun(runId, pollWhile);

  // The tab lives in the address (?tab=), so links, reloads and notifications land on it.
  const fromUrl = params.get("tab");
  const tab: Tab = TABS.includes(fromUrl as Tab) ? (fromUrl as Tab) : "plan";
  const [pane, setPane] = useState<"chat" | "preview">("chat");

  const setTab = useCallback(
    (next: Tab) => {
      setPane("preview");
      // Next keeps useSearchParams in sync with history.replaceState: no navigation needed.
      const url = new URL(window.location.href);
      if (next === "plan") url.searchParams.delete("tab");
      else url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url);
      document.getElementById("preview-pane")?.scrollTo({ top: 0 });
    },
    [],
  );

  if (notFound) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-6 px-4 py-32 text-center">
        <p className="text-lg text-muted">{ta("notFound")}</p>
        <Link href="/app" className={buttonClass("primary")}>
          {t("backToDashboard")}
        </Link>
      </div>
    );
  }
  if (!run) return <div className="m-6 h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  const ctl: RunControl = { run, setRun, restartPolling };
  const client = clients?.find((c) => c.id === run.clientId) ?? null;
  const openDeals = () => setTab("deals");
  const needsYou = run.outreach?.deals.filter((d) => d.status === "needs_you" || d.production?.task).length ?? 0;
  const fresh = freshClientFeedback(run);
  const clientNew = fresh.campaigns.length + fresh.creators.length;
  const markGrace = () => (grace.current = Date.now() + GRACE_MS);

  return (
    <div className="flex h-[calc(100dvh-4rem)] flex-col lg:grid lg:grid-cols-[minmax(340px,420px)_1fr]">
      {/* Phones: one pane at a time. */}
      <div role="tablist" aria-label={t("panes")} className="flex shrink-0 gap-1 border-b border-line p-2 lg:hidden">
        {(["chat", "preview"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={pane === p}
            onClick={() => setPane(p)}
            className={`h-9 flex-1 rounded-full text-sm ${pane === p ? "bg-white/10 text-fg" : "text-muted"}`}
          >
            {t(p)}
          </button>
        ))}
      </div>

      <section aria-label={t("chat")} className={`min-h-0 flex-1 flex-col border-line lg:flex lg:border-r ${pane === "chat" ? "flex" : "hidden"}`}>
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            {client ? (
              <Link href={`/app/c/${client.id}`} className="block truncate text-xs text-subtle hover:text-fg">
                ← {client.name}
              </Link>
            ) : null}
            <p className="truncate font-medium">{run.brand?.name ?? run.input.url.replace(/^https?:\/\//, "")}</p>
          </div>
          {run.demo ? <span className="shrink-0 rounded-full border border-violet/40 px-2 py-0.5 text-[11px] text-[#c4b5fd]">{t("demo")}</span> : null}
        </header>
        <ChatPanel ctl={ctl} onSent={markGrace} onOpenDeals={openDeals} />
      </section>

      <section aria-label={t("preview")} className={`min-h-0 flex-1 flex-col lg:flex ${pane === "preview" ? "flex" : "hidden"}`}>
        <div role="tablist" aria-label={t("preview")} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line px-4 py-2">
          {TABS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`tab-${k}`}
              aria-selected={tab === k}
              aria-controls="preview-pane"
              onClick={() => setTab(k)}
              className={`flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm transition-colors ${tab === k ? "bg-white/10 text-fg" : "text-muted hover:text-fg"}`}
            >
              {t(`tabs.${k}`)}
              {k === "deals" && needsYou ? <span className="rounded-full bg-coral/15 px-1.5 text-[11px] text-coral">{needsYou}</span> : null}
              {k === "client" && clientNew ? <span className="rounded-full bg-coral/15 px-1.5 text-[11px] text-coral">{clientNew}</span> : null}
            </button>
          ))}
        </div>
        <div id="preview-pane" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 sm:px-6">
          {tab === "plan" ? (
            <CampaignRoom ctl={ctl} onOpenDeals={openDeals} />
          ) : tab === "deals" ? (
            run.outreach || run.brand ? (
              <div className="pb-8">
                <OutreachRoom ctl={ctl} clientSettings={client?.settings} />
              </div>
            ) : (
              <p className="card p-6 text-muted">{t("dealsLater")}</p>
            )
          ) : tab === "client" ? (
            <ClientTab ctl={ctl} onSent={markGrace} />
          ) : run.outreach ? (
            <ResultsRoom runId={run.id} />
          ) : (
            <p className="card p-6 text-muted">{t("resultsLater")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
