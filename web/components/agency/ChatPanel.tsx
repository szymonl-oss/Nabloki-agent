"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { freshClientFeedback, isRunning, type Run } from "@/lib/agent/schemas";
import type { ChatCard, ChatMessage, ChatStep } from "@/lib/chat/schemas";
import type { RunControl } from "@/components/app/useRun";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { ArrowRightIcon, CheckIcon } from "@/components/ui/icons";
import { ChoiceCard, type ChoiceBody } from "./ChoiceCard";
import { useCopy } from "@/components/ui/useCopy";

type CardState = "busy" | "done" | "stale";

const cardKey = (c: ChatCard) =>
  c.kind === "choice" ? `choice:${c.id}` : c.kind === "approve_message" ? `m:${c.messageId}` : "dealId" in c ? `${c.kind}:${c.dealId}` : `${c.kind}:${c.title}`;

function Card({ card, state, onAct, onOpenDeals }: { card: ChatCard; state?: CardState; onAct: (body: Record<string, unknown>) => void; onOpenDeals: () => void }) {
  const t = useTranslations("agency.chat.cards");
  const copy = useCopy();
  const [copied, setCopied] = useState(false);
  const small = buttonClass("secondary", "h-9 px-3 text-sm");
  const primary = buttonClass("primary", "h-9 px-3 text-sm");

  let body: ReactNode = null;
  let actions: ReactNode = null;
  switch (card.kind) {
    case "approve_message":
      body = <p className="line-clamp-3 text-muted">{card.preview}</p>;
      actions = (
        <>
          <button type="button" className={primary} disabled={!!state} onClick={() => onAct({ action: "approve", messageId: card.messageId })}>
            {t("send")}
          </button>
          <button type="button" className={small} onClick={onOpenDeals}>
            {t("open")}
          </button>
        </>
      );
      break;
    case "approve_contract":
      actions = (
        <>
          <button type="button" className={primary} disabled={!!state} onClick={() => onAct({ action: "approve_contract", dealId: card.dealId })}>
            {t("approveContract")}
          </button>
          <button type="button" className={small} onClick={onOpenDeals}>
            {t("open")}
          </button>
        </>
      );
      break;
    case "pay_invoice":
      body = <p className="text-muted">{card.amount}</p>;
      actions = (
        <button type="button" className={primary} disabled={!!state} onClick={() => onAct({ action: "mark_paid", dealId: card.dealId })}>
          {t("markPaid")}
        </button>
      );
      break;
    case "escalation":
      body = <p className="line-clamp-3 text-muted">{card.summary}</p>;
      actions = (
        <button type="button" className={primary} onClick={onOpenDeals}>
          {t("decide")}
        </button>
      );
      break;
    case "link":
      actions = (
        sameSite(card.url) ? (
          <a href={card.url} className={small}>
            {t("openLink")}
          </a>
        ) : (
          <a href={card.url} target="_blank" rel="noopener noreferrer" className={small}>
            {t("openLink")} ↗
          </a>
        )
      );
      break;
    case "copy":
      body = <p className="whitespace-pre-line text-muted">{card.text}</p>;
      actions = (
        <button type="button" className={small} onClick={async () => { if (await copy(card.text, t("copied"))) setCopied(true); }}>
          {copied ? t("copied") : t("copy")}
        </button>
      );
      break;
  }

  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line-strong bg-bg/60 p-3 text-sm">
      <p className="flex items-center gap-2">
        <span className="eyebrow text-[10px]">{t(`kinds.${card.kind}`)}</span>
        <span className="truncate font-medium">{card.title}</span>
      </p>
      {body}
      <div className="flex flex-wrap items-center gap-2">
        {state === "done" ? <span className="text-success">✓ {t("done")}</span> : state === "stale" ? <span className="text-subtle">{t("stale")}</span> : actions}
      </div>
    </div>
  );
}

const LIVE_MS = 600;

/** Reveals a fresh agent reply character by character; history and reduced motion show it at once. */
function useTypewriter(text: string, animate: boolean) {
  const [shown, setShown] = useState(animate ? 0 : text.length);
  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    const start = performance.now();
    // About 1.2 s for an average reply, never slower than ~90 characters per second.
    const duration = Math.min(1800, Math.max(400, text.length * 11));
    const tick = (now: number) => {
      const n = Math.min(text.length, Math.ceil(((now - start) / duration) * text.length));
      setShown(n);
      if (n < text.length) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, animate]);
  return { visible: text.slice(0, shown), done: shown >= text.length };
}

function Bubble({ m, fresh, children }: { m: Pick<ChatMessage, "role" | "text" | "steps">; fresh?: boolean; children?: ReactNode }) {
  const t = useTranslations("agency.chat");
  const reduce = useReducedMotion();
  const user = m.role === "user";
  const { visible, done } = useTypewriter(m.text, Boolean(fresh && !user && !reduce));
  return (
    <motion.li
      initial={fresh && !reduce && !user ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25 }}
      className={`flex flex-col gap-2 ${user ? "items-end" : "items-start"}`}
    >
      {m.steps?.length ? (
        <details className="group max-w-[92%] text-xs text-subtle">
          <summary className="cursor-pointer list-none hover:text-muted">
            <span className="inline-block transition-transform group-open:rotate-90">›</span> {t("didSteps", { count: m.steps.length })}
          </summary>
          <ol className="mt-1.5 flex flex-col gap-1 border-l border-line pl-3">
            {m.steps.map((s, i) => (
              <li key={i}>{s}</li>
            ))}
          </ol>
        </details>
      ) : null}
      <p
        className={`max-w-[92%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${user ? "rounded-br-md bg-violet/90 text-white" : "rounded-bl-md border border-line bg-surface-2 text-fg"}`}
      >
        {visible}
        {!done ? <span className="ml-0.5 inline-block h-4 w-[2px] translate-y-0.5 animate-pulse bg-fg/70" aria-hidden /> : null}
      </p>
      {children && done ? (
        <motion.div initial={fresh && !reduce ? { opacity: 0, y: 6 } : false} animate={{ opacity: 1, y: 0 }} className="flex w-full max-w-[92%] flex-col gap-2">
          {children}
        </motion.div>
      ) : null}
    </motion.li>
  );
}

/** The agent's turn in progress: each step with a spinner, then a check. */
function LiveSteps({ steps }: { steps: ChatStep[] }) {
  const t = useTranslations("agency.chat");
  const reduce = useReducedMotion();
  return (
    <li className="flex flex-col gap-1.5 rounded-2xl border border-line bg-surface-2/60 px-4 py-3 text-sm" role="status">
      <span className="eyebrow text-[10px]">{t("working")}</span>
      <ol className="flex flex-col gap-1.5">
        <AnimatePresence initial={false}>
          {(steps.length ? steps : [{ text: t("typing"), at: "", done: false }]).map((s, i) => (
            <motion.li
              key={`${i}-${s.text}`}
              initial={reduce ? false : { opacity: 0, x: -6 }}
              animate={{ opacity: 1, x: 0 }}
              className={`flex items-center gap-2 ${s.done ? "text-muted" : "text-fg"}`}
            >
              {s.done ? (
                <CheckIcon width={14} height={14} className="shrink-0 text-success" />
              ) : (
                <span className="size-3.5 shrink-0 animate-spin rounded-full border-2 border-violet/30 border-t-violet" aria-hidden />
              )}
              {s.text}
            </motion.li>
          ))}
        </AnimatePresence>
      </ol>
    </li>
  );
}

function suggestions(run: Run, t: (k: string) => string): string[] {
  if (isRunning(run.status)) return [t("status")];
  const fresh = freshClientFeedback(run);
  const feedback = fresh.campaigns.length + fresh.creators.length ? [t("applyFeedback")] : [];
  if (run.outreach) return [...feedback, t("status"), run.outreach.paused ? t("resume") : t("pause"), t("clientUpdate"), t("report"), t("shareLink")];
  const liked = run.creators.some((c) => !c.archived && c.vote === "up");
  return [...feedback, t("bolder"), t("moreCreators"), ...(liked ? [t("handOver")] : []), t("shareLink"), t("report"), t("status")];
}

export function ChatPanel({ ctl, onSent, onOpenDeals }: { ctl: RunControl; onSent: () => void; onOpenDeals: () => void }) {
  const t = useTranslations("agency.chat");
  const ts = useTranslations("app.status");
  const tc = useTranslations("agency.chat.chips");
  const toast = useToast();
  const { run, restartPolling } = ctl;
  const [text, setText] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const [activity, setActivity] = useState<ChatStep[]>([]);
  // Messages already there when the page opened are history: no typing effect for them.
  const [history] = useState(() => new Set((run.chat ?? []).map((m) => m.id)));
  const list = useRef<HTMLDivElement>(null);
  const messages = run.chat ?? [];
  const busy = pending !== null || Boolean(run.chatBusy);
  const steps = run.chatBusy ? (activity.length ? activity : (run.chatActivity ?? [])) : [];

  // Keep the newest message in view.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, busy, steps.length]);

  // While the agent answers: a light poll for its steps, then the full run once the reply is in.
  const chatLength = messages.length;
  useEffect(() => {
    if (!run.chatBusy) return;
    let stopped = false;
    const id = setInterval(async () => {
      const res = await fetch(`/api/runs/${run.id}/chat/live`, { cache: "no-store" }).catch(() => null);
      if (stopped || !res?.ok) return;
      const live = (await res.json()) as { busy: boolean; activity: ChatStep[]; chatLength: number };
      setActivity(live.activity);
      if (!live.busy || live.chatLength > chatLength) {
        stopped = true;
        clearInterval(id);
        const full = await fetch(`/api/runs/${run.id}`, { cache: "no-store" }).catch(() => null);
        if (full?.ok) restartPolling((await full.json()) as Run);
        setActivity([]);
      }
    }, LIVE_MS);
    return () => {
      stopped = true;
      clearInterval(id);
    };
  }, [run.chatBusy, run.id, chatLength, restartPolling]);

  async function send(value: string, e?: FormEvent) {
    e?.preventDefault();
    const msg = value.trim();
    if (!msg) return;
    if (busy) {
      setError(t("errors.busy"));
      return;
    }
    // Show the message right away; the server's copy replaces it a moment later.
    setPending(msg);
    setText("");
    setError(null);
    const res = await fetch(`/api/runs/${run.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: msg }),
    }).catch(() => null);
    setPending(null);
    if (res?.ok) {
      onSent();
      restartPolling((await res.json()) as Run);
    } else {
      setText(msg);
      setError(t(res?.status === 409 ? "errors.busy" : "errors.generic"));
    }
  }

  async function act(card: ChatCard, body: Record<string, unknown>) {
    const key = cardKey(card);
    setCards((s) => ({ ...s, [key]: "busy" }));
    const res = await fetch(`/api/runs/${run.id}/outreach/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }).catch(() => null);
    setCards((s) => ({ ...s, [key]: res?.ok ? "done" : "stale" }));
    toast(t(res?.ok ? "cards.done" : "cards.stale"), res?.ok ? "ok" : "error");
    if (res?.ok) restartPolling((await res.json()) as Run);
  }

  /** An answer clicked on a question card: saved at once; a chat question also gets the agent's reply. */
  async function answer(messageId: string, cardId: string, target: string, body: ChoiceBody) {
    const res = await fetch(`/api/runs/${run.id}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messageId, cardId, ...body }),
    }).catch(() => null);
    if (!res?.ok) {
      toast(t(res?.status === 409 ? "errors.busy" : "errors.generic"), "error");
      return false;
    }
    if (target !== "kickoff") onSent();
    restartPolling((await res.json()) as Run);
    return true;
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send(text);
    }
  }

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-4 py-5" aria-live="polite">
        <ul className="flex flex-col gap-4">
          {messages.length === 0 && !pending ? <Bubble m={{ role: "agent", text: t("welcome") }} /> : null}
          {messages.map((m) => (
            <Bubble key={m.id} m={m} fresh={!history.has(m.id)}>
              {m.cards?.length
                ? m.cards.map((c) =>
                    c.kind === "choice" ? (
                      <ChoiceCard key={`${m.id}:${c.id}`} card={c} run={run} disabled={c.target === "chat" && busy} onAnswer={(body) => answer(m.id, c.id, c.target, body)} />
                    ) : (
                      <Card key={cardKey(c)} card={c} state={cards[cardKey(c)]} onAct={(body) => act(c, body)} onOpenDeals={onOpenDeals} />
                    ),
                  )
                : null}
            </Bubble>
          ))}
          {pending ? <Bubble m={{ role: "user", text: pending }} fresh /> : null}
          {busy ? <LiveSteps steps={steps} /> : null}
        </ul>
      </div>

      <div className="border-t border-line p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {isRunning(run.status) ? (
          <p className="mb-2 flex items-center gap-2 px-1 text-xs text-success">
            <span className="size-1.5 animate-pulse rounded-full bg-success" />
            {ts(run.status)}
          </p>
        ) : null}
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1 pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-32px),transparent)] [scrollbar-width:none]">
          {suggestions(run, tc).map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => send(s)}
              className="shrink-0 rounded-full border border-line px-3 py-1.5 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
        <form onSubmit={(e) => send(text, e)} className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface p-1.5 transition-colors focus-within:border-violet">
          <label htmlFor="chat-input" className="sr-only">
            {t("label")}
          </label>
          <textarea
            id="chat-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            rows={2}
            maxLength={2000}
            placeholder={t("placeholder")}
            className="max-h-40 min-h-11 flex-1 resize-none bg-transparent px-2.5 py-2 text-[15px] text-fg placeholder:text-subtle outline-none"
          />
          <button type="submit" disabled={busy || !text.trim()} aria-label={t("send")} className={buttonClass("primary", "size-11 shrink-0 !px-0")}>
            <ArrowRightIcon />
          </button>
        </form>
        <p role="status" className="min-h-4 px-1 pt-1 text-xs text-coral">
          {error}
        </p>
      </div>
    </div>
  );
}

/** A link to our own app (opened in place) or to another site (new tab). */
function sameSite(url: string) {
  try {
    return typeof window !== "undefined" && new URL(url, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}
