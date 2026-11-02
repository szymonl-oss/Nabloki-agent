"use client";

import { useLocale, useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import type { Run } from "@/lib/agent/schemas";
import type { Deal, Message, OutreachEvent, OutreachSettings } from "@/lib/outreach/schemas";
import { useAgency } from "@/components/agency/AgencyContext";
import { buttonClass } from "@/components/ui/Button";
import { defaultProductionSettings } from "@/lib/production/policy";
import { OutreachSettingsForm } from "./OutreachSettingsForm";
import { ProductionSettingsForm, ProductionSummary, ProductionTaskCard } from "./ProductionPanel";
import { HeldFor } from "./HeldFor";

type Act = (body: Record<string, unknown>) => Promise<void>;

const statusColor: Record<Deal["status"], string> = {
  finding_contact: "text-muted border-line",
  manual: "text-[#d8ccff] border-violet/40 bg-violet/10",
  ready: "text-muted border-line-strong",
  contacted: "text-muted border-line-strong",
  replied: "text-fg border-line-strong bg-white/[0.04]",
  needs_you: "text-coral border-coral/40 bg-coral/10",
  agreed: "text-success border-success/40 bg-success/10",
  declined: "text-subtle border-line",
  opted_out: "text-subtle border-line",
  no_response: "text-subtle border-line",
  stopped: "text-subtle border-line",
};

function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

function formatLeft(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
}

function MessageEditor({ message, onSave, onCancel }: { message: Message; onSave: (subject: string, body: string) => void; onCancel: () => void }) {
  const t = useTranslations("outreach.board.decisions");
  const [subject, setSubject] = useState(message.subject);
  const [body, setBody] = useState(message.body);
  return (
    <div className="flex flex-col gap-2">
      {message.kind !== "dm" ? (
        <input value={subject} onChange={(e) => setSubject(e.target.value)} className="h-10 rounded-xl border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet" />
      ) : null}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={8} className="rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-sm text-fg outline-none focus:border-violet" />
      <div className="flex gap-2">
        <button type="button" onClick={() => onSave(subject, body)} className={buttonClass("primary", "h-9 px-4 text-sm")}>
          {t("save")}
        </button>
        <button type="button" onClick={onCancel} className={buttonClass("secondary", "h-9 px-4 text-sm")}>
          ✕
        </button>
      </div>
    </div>
  );
}

function MessageBody({ message }: { message: Message }) {
  return <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed text-fg/90">{message.body}</pre>;
}

function DecisionCard({ deal, act, locale }: { deal: Deal; act: Act; locale: string }) {
  const t = useTranslations("outreach.board.decisions");
  const awaiting = deal.messages.find((m) => m.status === "awaiting_approval");
  const [editing, setEditing] = useState(false);
  const [reply, setReply] = useState(deal.escalation?.suggestedReply ?? "");
  const lastIn = [...deal.messages].reverse().find((m) => m.direction === "in");
  const money = (r: { amount: number; currency: string }) => {
    try {
      return new Intl.NumberFormat(locale, { style: "currency", currency: r.currency, maximumFractionDigits: 0 }).format(r.amount);
    } catch {
      return `${r.amount} ${r.currency}`;
    }
  };

  if (awaiting && deal.status !== "needs_you") {
    return (
      <article className="rounded-2xl border border-line-strong bg-bg/50 p-5">
        <p className="eyebrow text-[10px]">{t("approveTitle")}</p>
        <h3 className="mt-1 text-lg font-semibold tracking-tight">{deal.creatorName}</h3>
        <p className="mt-1 text-sm text-muted">
          {deal.email} · {awaiting.subject}
        </p>
        {awaiting.heldFor?.length ? <HeldFor reasons={awaiting.heldFor} title={t("heldTitle")} className="mt-3" /> : null}
        <div className="mt-3 rounded-xl border border-line bg-surface p-4">
          {editing ? (
            <MessageEditor
              message={awaiting}
              onCancel={() => setEditing(false)}
              onSave={async (subject, body) => {
                await act({ action: "edit", messageId: awaiting.id, subject, body });
                setEditing(false);
              }}
            />
          ) : (
            <MessageBody message={awaiting} />
          )}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => act({ action: "approve", messageId: awaiting.id })} className={buttonClass("primary", "h-10 px-4 text-sm")}>
            {t("approve")}
          </button>
          <button type="button" onClick={() => setEditing(true)} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("edit")}
          </button>
          <button type="button" onClick={() => act({ action: "cancel", messageId: awaiting.id })} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("cancel")}
          </button>
        </div>
      </article>
    );
  }

  const esc = deal.escalation;
  return (
    <article className="rounded-2xl border border-coral/30 bg-coral/[0.06] p-5">
      <p className="eyebrow text-[10px] !text-coral">{esc ? t(`reasons.${esc.reason}`) : ""}</p>
      <h3 className="mt-1 text-lg font-semibold tracking-tight">{deal.creatorName}</h3>
      {deal.proposedRate ? <p className="mt-1 font-mono text-sm text-fg">{money(deal.proposedRate)}</p> : null}
      {lastIn ? (
        <div className="mt-3">
          <p className="eyebrow text-[10px]">{t("creatorSaid")}</p>
          <p className="mt-1 whitespace-pre-wrap text-sm text-muted">{lastIn.body.slice(0, 600)}</p>
        </div>
      ) : null}
      {esc?.recommendation ? (
        <div className="mt-3 rounded-xl border border-line bg-surface p-3">
          <p className="eyebrow text-[10px]">{t("recommendation")}</p>
          <p className="mt-1 text-[15px]">{esc.recommendation}</p>
        </div>
      ) : null}
      {deal.email ? (
        <label className="mt-3 flex flex-col gap-1.5">
          <span className="eyebrow text-[10px]">{t("suggested")}</span>
          <textarea value={reply} onChange={(e) => setReply(e.target.value)} rows={5} className="rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-sm text-fg outline-none focus:border-violet" />
        </label>
      ) : null}
      <div className="mt-4 flex flex-wrap gap-2">
        {deal.email ? (
          // When the creator accepted, confirming the deal is the person's main action.
          <div className={`flex flex-wrap gap-2 ${esc?.reason === "agreement" ? "flex-row-reverse justify-end" : ""}`}>
            <button type="button" disabled={!reply.trim()} onClick={() => act({ action: "resolve", dealId: deal.id, decision: "send", body: reply })} className={buttonClass(esc?.reason === "agreement" ? "secondary" : "primary", "h-10 px-4 text-sm disabled:opacity-50")}>
              {t("sendReply")}
            </button>
            <button type="button" disabled={!reply.trim()} onClick={() => act({ action: "resolve", dealId: deal.id, decision: "send", body: reply, agreed: true })} className={buttonClass(esc?.reason === "agreement" ? "primary" : "secondary", "h-10 px-4 text-sm disabled:opacity-50")}>
              {t("sendAndAgree")}
            </button>
          </div>
        ) : null}
        <button type="button" onClick={() => act({ action: "resolve", dealId: deal.id, decision: "close" })} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
          {t("close")}
        </button>
      </div>
    </article>
  );
}

/** Who looks after the deal, internal notes and what people did: never sent to the creator. */
function DealTeam({ deal, events, act, locale }: { deal: Deal; events: OutreachEvent[]; act: Act; locale: string }) {
  const t = useTranslations("outreach.board.team");
  const { members } = useAgency();
  const [note, setNote] = useState("");
  const history = events.filter((e) => e.dealId === deal.id && e.by).slice(-8).reverse();
  const name = (email: string) => members.find((m) => m.email === email)?.name ?? email;

  return (
    <div className="grid gap-4 border-t border-line p-4 text-sm md:grid-cols-2">
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1.5">
          <span className="eyebrow text-[10px]">{t("assignee")}</span>
          <select
            value={deal.assignee ?? ""}
            onChange={(e) => act({ action: "assign", dealId: deal.id, assignee: e.target.value || null })}
            className="h-10 rounded-xl border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet"
          >
            <option value="">{t("nobody")}</option>
            {members.map((m) => (
              <option key={m.email} value={m.email}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        {history.length ? (
          <div>
            <p className="eyebrow mt-2 text-[10px]">{t("history")}</p>
            <ul className="mt-1.5 flex flex-col gap-1 text-xs text-muted">
              {history.map((e, i) => (
                <li key={i}>
                  {new Date(e.at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })} · {name(e.by!)}: {t(`actions.${e.detail}`)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <p className="eyebrow text-[10px]">{t("notes")}</p>
        {deal.notes?.length ? (
          <ul className="flex flex-col gap-1.5">
            {deal.notes.map((n) => (
              <li key={n.id} className="rounded-xl bg-white/[0.04] px-3 py-2">
                <p className="text-[11px] text-subtle">
                  {name(n.by)} · {new Date(n.at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" })}
                </p>
                <p className="whitespace-pre-line">{n.text}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-subtle">{t("noNotes")}</p>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!note.trim()) return;
            act({ action: "note", dealId: deal.id, text: note });
            setNote("");
          }}
          className="flex gap-2"
        >
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={2000}
            placeholder={t("notePlaceholder")}
            aria-label={t("notePlaceholder")}
            className="h-10 min-w-0 flex-1 rounded-xl border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet"
          />
          <button type="submit" className={buttonClass("secondary", "h-10 px-3 text-sm")}>
            {t("add")}
          </button>
        </form>
      </div>
    </div>
  );
}

function DealRow({ runId, deal, act, locale, events, focus }: { runId: string; deal: Deal; act: Act; locale: string; events: OutreachEvent[]; focus: boolean }) {
  const t = useTranslations("outreach.board");
  const [open, setOpen] = useState(focus);
  const row = useRef<HTMLLIElement>(null);
  const { members } = useAgency();
  const owner = members.find((m) => m.email === deal.assignee);

  // Opened from the collaborations board or the creator database: bring it into view.
  useEffect(() => {
    if (focus) row.current?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focus]);
  const [copied, setCopied] = useState(false);
  const manual = deal.messages.find((m) => m.status === "manual");
  const closed = ["declined", "opted_out", "no_response", "stopped"].includes(deal.status);
  const rate = deal.agreedRate ?? deal.proposedRate;

  return (
    <li ref={row} className={`rounded-2xl border bg-bg/40 ${focus ? "border-violet/60 ring-2 ring-violet/30" : "border-line"}`}>
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-medium">
            <span className="truncate">{deal.creatorName}</span>
            {owner ? <span className="shrink-0 rounded-full bg-violet/20 px-2 py-0.5 text-[11px] font-normal text-[#d8ccff]">{owner.name}</span> : null}
            {deal.notes?.length ? <span className="shrink-0 text-xs font-normal text-subtle">💬 {deal.notes.length}</span> : null}
          </p>
          <p className="truncate text-sm text-muted">
            {deal.email ?? "—"}
            {deal.emailSource ? (
              <>
                {" · "}
                <a href={deal.emailSource} target="_blank" rel="noreferrer" className="underline decoration-white/20 underline-offset-4 hover:text-fg">
                  {t("deals.source")}
                </a>
              </>
            ) : null}
            {rate ? ` · ${deal.agreedRate ? t("deals.agreedRate") : t("deals.rate")}: ${rate.amount} ${rate.currency}` : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`whitespace-nowrap rounded-full border px-2.5 py-1 text-xs ${statusColor[deal.status]}`}>{t(`statuses.${deal.status}`)}</span>
          <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="whitespace-nowrap text-sm text-muted hover:text-fg">
            {open ? t("deals.hide") : t("deals.details")}
          </button>
          {!closed && deal.status !== "agreed" ? (
            <button type="button" onClick={() => act({ action: "stop_deal", dealId: deal.id })} className="text-sm text-subtle hover:text-coral">
              {t("deals.stop")}
            </button>
          ) : null}
        </div>
      </div>

      {deal.production ? <ProductionSummary runId={runId} deal={deal} /> : null}

      {manual && open ? (
        <div className="mx-4 mb-3 rounded-xl border border-violet/30 bg-violet/10 p-3 text-sm text-[#d8ccff]">
          {t("deals.noEmail")}
          <button
            type="button"
            className="ml-2 underline underline-offset-4"
            onClick={async () => {
              await navigator.clipboard?.writeText(manual.body).catch(() => {});
              setCopied(true);
            }}
          >
            {copied ? t("deals.copied") : t("deals.copy")}
          </button>
        </div>
      ) : null}

      {open ? <DealTeam deal={deal} events={events} act={act} locale={locale} /> : null}

      {open && deal.messages.length ? (
        <ol className="flex flex-col gap-2 border-t border-line p-4">
          {deal.messages.map((m) => (
            <li
              key={m.id}
              className={`rounded-xl border p-3 ${m.direction === "in" ? "border-line-strong bg-white/[0.04] sm:mr-12" : "border-line bg-surface sm:ml-12"} ${m.status === "cancelled" ? "opacity-50" : ""}`}
            >
              <p className="mb-1.5 flex flex-wrap gap-x-3 text-xs text-subtle">
                <span className="font-medium text-muted">{t(`kinds.${m.kind}`)}</span>
                <span>{t(`messageStatus.${m.status}`)}</span>
                {m.sentAt ? <span>{new Date(m.sentAt).toLocaleString(locale)}</span> : null}
              </p>
              {m.subject ? <p className="mb-1 text-sm font-medium">{m.subject}</p> : null}
              <MessageBody message={m} />
            </li>
          ))}
        </ol>
      ) : null}
    </li>
  );
}

export function OutreachBoard({ run, act }: { run: Run; act: Act }) {
  const t = useTranslations("outreach");
  const focusDeal = useSearchParams().get("deal");
  const tr = useTranslations("results");
  const locale = useLocale();
  const now = useNow();
  const o = run.outreach!;
  const [showSettings, setShowSettings] = useState(false);
  const [draftSettings, setDraftSettings] = useState<OutreachSettings>(o.settings);
  const [saved, setSaved] = useState(false);

  const decisions = o.deals.filter((d) => d.status === "needs_you" || d.messages.some((m) => m.status === "awaiting_approval"));
  const productionTasks = o.deals.filter((d) => d.production?.task);
  const vetoQueue = useMemo(
    () =>
      o.deals
        .flatMap((d) => d.messages.filter((m) => m.status === "scheduled" && m.sendAt).map((m) => ({ deal: d, message: m })))
        .sort((a, b) => a.message.sendAt!.localeCompare(b.message.sendAt!)),
    [o.deals],
  );
  const stats = {
    queued: vetoQueue.length,
    sentToday: o.sentLog.filter((x) => now - new Date(x).getTime() < 86_400_000).length,
    replies: o.deals.filter((d) => d.messages.some((m) => m.direction === "in")).length,
    needsYou: decisions.length + productionTasks.length,
    agreed: o.deals.filter((d) => d.status === "agreed").length,
    published: o.deals.filter((d) => d.production?.stage === "published").length,
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span role="status" className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${o.paused ? "border-coral/40 text-coral" : "border-success/40 text-success"}`}>
            <span className={`size-2 rounded-full ${o.paused ? "bg-coral" : "animate-pulse bg-success"}`} />
            {o.paused ? t("board.paused") : t("board.working")}
          </span>
          {o.deals.some((d) => d.production?.results) ? (
            <Link href={`/app/${run.id}?tab=results`} className={buttonClass("secondary", "h-10 px-4 text-sm !border-success/50 !text-success")}>
              {tr("open")}
            </Link>
          ) : null}
          <button type="button" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings} className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {showSettings ? t("board.hideSettings") : t("board.settings")}
          </button>
          <button
            type="button"
            onClick={() => act({ action: o.paused ? "resume" : "pause" })}
            className={buttonClass(o.paused ? "primary" : "secondary", `h-10 px-4 text-sm ${o.paused ? "" : "!border-coral/50 !text-coral"}`)}
          >
            {o.paused ? t("board.resume") : t("board.pause")}
          </button>
        </div>
      </header>

      {run.demo ? <p className="rounded-2xl border border-violet/30 bg-violet/10 px-4 py-3 text-sm text-[#d8ccff]">{t("demoNote")}</p> : null}

      {showSettings ? (
        <section className="card p-6 sm:p-8">
          <OutreachSettingsForm
            value={draftSettings}
            onChange={(s) => {
              setDraftSettings(s);
              setSaved(false);
            }}
          />
          {run.brand ? (
            <div className="mt-8 border-t border-line pt-8">
              <ProductionSettingsForm
                value={draftSettings.production ?? defaultProductionSettings({ brand: run.brand, locale: run.locale })}
                onChange={(production) => {
                  setDraftSettings({ ...draftSettings, production });
                  setSaved(false);
                }}
              />
            </div>
          ) : null}
          <button
            type="button"
            onClick={async () => {
              await act({ action: "settings", settings: draftSettings });
              setSaved(true);
            }}
            className={buttonClass("primary", "mt-6")}
          >
            {saved ? t("setup.saved") : t("setup.save")}
          </button>
        </section>
      ) : null}

      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {(Object.keys(stats) as (keyof typeof stats)[]).map((k) => (
          <div key={k} className={`card px-4 py-3 ${k === "needsYou" && stats.needsYou ? "!border-coral/40" : ""}`}>
            <dt className="eyebrow text-[10px]">{t(`board.stats.${k}`)}</dt>
            <dd className="display mt-1 text-3xl">
              {stats[k]}
              {k === "sentToday" ? <span className="ml-1 font-sans text-sm font-normal tracking-normal text-subtle">/ {o.settings.dailyLimit}</span> : null}
            </dd>
          </div>
        ))}
      </dl>

      <section aria-labelledby="decisions-title" className="card p-5 sm:p-6">
        <h2 id="decisions-title" className="text-lg font-semibold tracking-tight">
          {t("board.decisions.title")} {stats.needsYou ? <span className="text-coral">· {stats.needsYou}</span> : null}
        </h2>
        {stats.needsYou ? (
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {decisions.map((d) => (
              <DecisionCard key={`${d.id}-${d.messages.length}-${d.status}`} deal={d} act={act} locale={locale} />
            ))}
            {productionTasks.map((d) => (
              <ProductionTaskCard key={`p-${d.id}-${d.production!.task!.kind}-${d.production!.reviews.length}`} deal={d} act={act} />
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-muted">{t("board.decisions.empty")}</p>
        )}
      </section>

      <section aria-labelledby="veto-title" className="card p-5 sm:p-6">
        <h2 id="veto-title" className="text-lg font-semibold tracking-tight">
          {t("board.veto.title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{t("board.veto.subtitle")}</p>
        {vetoQueue.length ? (
          <ul className="mt-4 flex flex-col gap-2">
            {vetoQueue.map(({ deal, message }) => {
              const left = new Date(message.sendAt!).getTime() - now;
              return (
                <li key={message.id} className="flex flex-col gap-3 rounded-2xl border border-line bg-bg/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {deal.creatorName} <span className="font-normal text-subtle">· {t(`board.kinds.${message.kind}`)}</span>
                    </p>
                    <p className="truncate text-sm text-muted">{message.subject || message.body.slice(0, 80)}</p>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <span className="w-full whitespace-nowrap font-mono text-xs text-subtle sm:w-auto">{left > 0 ? t("board.veto.in", { time: formatLeft(left) }) : t("board.veto.now")}</span>
                    <button type="button" onClick={() => act({ action: "cancel", messageId: message.id })} className={buttonClass("secondary", "h-9 whitespace-nowrap px-3 text-sm !border-coral/50 !text-coral")}>
                      {t("board.veto.stop")}
                    </button>
                    <button type="button" onClick={() => act({ action: "send_now", messageId: message.id })} className={buttonClass("secondary", "h-9 whitespace-nowrap px-3 text-sm")}>
                      {t("board.veto.sendNow")}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-subtle">{t("board.veto.empty")}</p>
        )}
      </section>

      <section aria-labelledby="deals-title" className="card p-5 sm:p-6">
        <h2 id="deals-title" className="text-lg font-semibold tracking-tight">
          {t("board.deals.title")} · {o.deals.length}
        </h2>
        {o.deals.length ? (
          <ul className="mt-4 flex flex-col gap-2">
            {o.deals.map((d) => (
              <DealRow key={d.id} runId={run.id} deal={d} act={act} locale={locale} events={o.events} focus={focusDeal === d.id} />
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted">{t("board.deals.empty")}</p>
        )}
      </section>

      <section aria-labelledby="olog-title" className="card p-5 sm:p-6">
        <h2 id="olog-title" className="text-lg font-semibold tracking-tight">
          {t("board.log.title")}
        </h2>
        <ol className="mt-3 max-h-72 overflow-y-auto font-mono text-[13px]">
          {/* People's actions live in each collaboration's history, not in the agent's log. */}
          {[...o.events].filter((e) => e.kind !== "person_action").reverse().slice(0, 60).map((e, i) => (
            <li key={`${e.at}-${i}`} className="flex gap-3 py-1 text-muted">
              <span className="shrink-0 text-subtle">{new Date(e.at).toLocaleTimeString(locale)}</span>
              <span className="min-w-0 break-words">{t(`board.log.events.${e.kind}`, { detail: e.detail ?? "" })}</span>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
