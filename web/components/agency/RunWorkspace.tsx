"use client";

import { motion, useReducedMotion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { freshClientFeedback, isRunning, type Run } from "@/lib/agent/schemas";
import { CampaignRoom } from "@/components/app/CampaignRoom";
import { useRun, type RunControl } from "@/components/app/useRun";
import { OutreachRoom, outreachActive } from "@/components/outreach/OutreachRoom";
import { ResultsRoom } from "@/components/results/ResultsRoom";
import { buttonClass } from "@/components/ui/Button";
import { useAgency } from "./AgencyContext";
import { ChatPanel } from "./ChatPanel";
import { OfferCard } from "./OfferCard";
import { ClientTab } from "./ClientTab";
import { typingIn } from "./CommandPalette";

const TABS = ["plan", "deals", "results", "client"] as const;
type Tab = (typeof TABS)[number];
/** A brand works for itself: no client to share the plan with or to price it for. */
const BRAND_TABS: readonly Tab[] = ["plan", "deals", "results"];

/** After a chat message the agent may start work a moment later: keep polling meanwhile. */
const GRACE_MS = 15000;

function EmptyState({ icon, title, text, action }: { icon: string; title: string; text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className="card flex flex-col items-center gap-3 px-6 py-14 text-center">
      <span className="grid size-12 place-items-center rounded-2xl border border-line bg-white/[0.04] text-2xl" aria-hidden>
        {icon}
      </span>
      <h2 className="text-lg font-semibold tracking-[-0.01em]">{title}</h2>
      <p className="max-w-md text-pretty text-muted">{text}</p>
      {action ? (
        <button type="button" onClick={action.onClick} className={buttonClass("secondary", "mt-2 h-10 px-4 text-sm")}>
          {action.label}
        </button>
      ) : null}
    </div>
  );
}

export function RunWorkspace({ runId }: { runId: string }) {
  const reduce = useReducedMotion();
  const t = useTranslations("agency.workspace");
  const ta = useTranslations("app");
  const locale = useLocale();
  const params = useSearchParams();
  const { clients, workspace } = useAgency();
  const isBrand = workspace?.kind === "brand";
  const tabs = isBrand ? BRAND_TABS : TABS;
  const grace = useRef(0);
  const pollWhile = useCallback((r: Run) => {
    if (r.chatBusy) grace.current = Date.now() + GRACE_MS;
    return isRunning(r.status) || Boolean(r.chatBusy) || outreachActive(r) || Date.now() < grace.current;
  }, []);
  const { run, setRun, notFound, restartPolling } = useRun(runId, pollWhile);

  // The tab lives in the address (?tab=), so links, reloads and notifications land on it.
  const fromUrl = params.get("tab");
  const tab: Tab = tabs.includes(fromUrl as Tab) ? (fromUrl as Tab) : "plan";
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

  // Alt+1…4 switch preview tabs, "/" jumps to the chat.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const n = /^Digit([1-4])$/.exec(e.code)?.[1];
      if (e.altKey && !e.metaKey && !e.ctrlKey && n && tabs[Number(n) - 1]) {
        e.preventDefault();
        setTab(tabs[Number(n) - 1]);
      } else if (e.key === "/" && !typingIn(e) && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setPane("chat");
        requestAnimationFrame(() => document.getElementById("chat-input")?.focus());
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setTab, tabs]);

  const clientName = clients?.find((c) => c.id === run?.clientId)?.name;
  const brandName = run?.brand?.name;
  useEffect(() => {
    if (!brandName && !clientName) return;
    const title = `${[clientName, brandName].filter(Boolean).join(" · ")} · Nabloki`;
    document.title = title;
    // The route's own metadata title can stream in after this; keep ours on the tab.
    const head = document.querySelector("head");
    const observer = new MutationObserver(() => {
      if (document.title !== title) document.title = title;
    });
    if (head) observer.observe(head, { subtree: true, childList: true, characterData: true });
    return () => observer.disconnect();
  }, [clientName, brandName]);

  // Phones: a dot on "Preview" when the plan changed while the chat was open.
  const signature = run ? `${run.round}:${run.status}:${run.campaigns.length}:${run.creators.length}:${run.outreach?.deals.length ?? 0}` : "";
  const [seen, setSeen] = useState(signature);
  const showPane = (p: "chat" | "preview") => {
    setPane(p);
    setSeen(signature);
  };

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
  const liked = run.creators.some((c) => !c.archived && c.vote === "up");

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
            onClick={() => showPane(p)}
            className={`relative flex h-10 flex-1 items-center justify-center gap-2 rounded-full text-sm ${pane === p ? "bg-white/10 text-fg" : "text-muted"}`}
          >
            {t(p)}
            {p === "preview" && pane === "chat" && seen !== signature ? <span className="size-2 rounded-full bg-violet" aria-label={t("changed")} /> : null}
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
          {tabs.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              id={`tab-${k}`}
              aria-selected={tab === k}
              aria-controls="preview-pane"
              onClick={() => setTab(k)}
              title={`Alt+${tabs.indexOf(k) + 1}`}
              className={`relative flex h-9 shrink-0 items-center gap-2 rounded-full px-4 text-sm transition-colors ${tab === k ? "text-fg" : "text-muted hover:text-fg"}`}
            >
              {tab === k ? <motion.span layoutId="preview-tab" className="absolute inset-0 rounded-full bg-white/10" transition={{ type: "spring", stiffness: 420, damping: 36 }} /> : null}
              <span className="relative">{t(`tabs.${k}`)}</span>
              {k === "deals" && needsYou ? <span className="relative rounded-full bg-coral/15 px-1.5 text-[11px] text-coral">{needsYou}</span> : null}
              {k === "client" && clientNew ? <span className="relative rounded-full bg-coral/15 px-1.5 text-[11px] text-coral">{clientNew}</span> : null}
            </button>
          ))}
        </div>
        <div id="preview-pane" role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 sm:px-6">
          <motion.div key={tab} initial={reduce ? false : { opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
            {tab === "plan" ? (
              <>
                {run.creators.length && !isBrand ? <OfferCard runId={run.id} /> : null}
                <CampaignRoom ctl={ctl} onOpenDeals={openDeals} />
              </>
            ) : tab === "deals" ? (
              run.outreach || run.brand ? (
                <div className="pb-8">
                  <OutreachRoom ctl={ctl} clientSettings={client?.settings} clientApproval={!isBrand && Boolean(client?.requireClientCreatorApproval)} />
                </div>
              ) : (
                <EmptyState icon="⏳" title={t("empty.dealsTitle")} text={t("dealsLater")} />
              )
            ) : tab === "client" ? (
              <ClientTab ctl={ctl} onSent={markGrace} />
            ) : run.outreach ? (
              <>
                <div className="mb-4 flex justify-end">
                  <a href={`/${locale}/app/${run.id}/report`} target="_blank" rel="noreferrer" className={buttonClass("secondary", "h-9 px-4 text-sm")}>
                    {t("pdf")} ↗
                  </a>
                </div>
                <ResultsRoom runId={run.id} />
              </>
            ) : (
              <EmptyState
                icon="📈"
                title={t("empty.resultsTitle")}
                text={t("resultsLater")}
                action={{ label: t(liked ? "empty.toDeals" : "empty.toPlan"), onClick: () => setTab(liked ? "deals" : "plan") }}
              />
            )}
          </motion.div>
        </div>
      </section>
    </div>
  );
}
