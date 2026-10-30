"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { freshClientFeedback, isRunning, type Run } from "@/lib/agent/schemas";
import type { ChatCard, ChatMessage } from "@/lib/chat/schemas";
import type { RunControl } from "@/components/app/useRun";
import { buttonClass } from "@/components/ui/Button";
import { ArrowRightIcon } from "@/components/ui/icons";

type CardState = "busy" | "done" | "stale";

const cardKey = (c: ChatCard) =>
  c.kind === "approve_message" ? `m:${c.messageId}` : "dealId" in c ? `${c.kind}:${c.dealId}` : `${c.kind}:${c.title}`;

function Card({ card, state, onAct, onOpenDeals }: { card: ChatCard; state?: CardState; onAct: (body: Record<string, unknown>) => void; onOpenDeals: () => void }) {
  const t = useTranslations("agency.chat.cards");
  const [copied, setCopied] = useState(false);
  const small = buttonClass("secondary", "h-9 px-3 text-sm");
  const primary = buttonClass("primary", "h-9 px-3 text-sm disabled:opacity-60");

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
        <a href={card.url} target="_blank" rel="noreferrer" className={small}>
          {t("openLink")} ↗
        </a>
      );
      break;
    case "copy":
      body = <p className="whitespace-pre-line text-muted">{card.text}</p>;
      actions = (
        <button type="button" className={small} onClick={() => navigator.clipboard?.writeText(card.text).then(() => setCopied(true))}>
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

function Bubble({ m, children }: { m: Pick<ChatMessage, "role" | "text">; children?: ReactNode }) {
  const user = m.role === "user";
  return (
    <li className={`flex flex-col gap-2 ${user ? "items-end" : "items-start"}`}>
      <p
        className={`max-w-[92%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed ${user ? "rounded-br-md bg-violet/90 text-white" : "rounded-bl-md border border-line bg-surface-2 text-fg"}`}
      >
        {m.text}
      </p>
      {children ? <div className="flex w-full max-w-[92%] flex-col gap-2">{children}</div> : null}
    </li>
  );
}

function suggestions(run: Run, t: (k: string) => string): string[] {
  if (isRunning(run.status)) return [t("status")];
  const fresh = freshClientFeedback(run);
  const feedback = fresh.campaigns.length + fresh.creators.length ? [t("applyFeedback")] : [];
  if (run.outreach) return [...feedback, t("status"), run.outreach.paused ? t("resume") : t("pause"), t("clientUpdate"), t("shareLink")];
  const liked = run.creators.some((c) => !c.archived && c.vote === "up");
  return [...feedback, t("bolder"), t("moreCreators"), ...(liked ? [t("handOver")] : []), t("shareLink"), t("status")];
}

export function ChatPanel({ ctl, onSent, onOpenDeals }: { ctl: RunControl; onSent: () => void; onOpenDeals: () => void }) {
  const t = useTranslations("agency.chat");
  const ts = useTranslations("app.status");
  const tc = useTranslations("agency.chat.chips");
  const { run, restartPolling } = ctl;
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<Record<string, CardState>>({});
  const list = useRef<HTMLDivElement>(null);
  const messages = run.chat ?? [];
  const busy = sending || Boolean(run.chatBusy);

  // Keep the newest message in view.
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [messages.length, busy]);

  async function send(value: string, e?: FormEvent) {
    e?.preventDefault();
    const msg = value.trim();
    if (!msg) return;
    if (busy) {
      setError(t("errors.busy"));
      return;
    }
    setSending(true);
    setError(null);
    const res = await fetch(`/api/runs/${run.id}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: msg }),
    }).catch(() => null);
    setSending(false);
    if (res?.ok) {
      setText("");
      onSent();
      restartPolling((await res.json()) as Run);
    } else setError(t(res?.status === 409 ? "errors.busy" : "errors.generic"));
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
    if (res?.ok) restartPolling((await res.json()) as Run);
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
          {messages.length === 0 ? <Bubble m={{ role: "agent", text: t("welcome") }} /> : null}
          {messages.map((m) => (
            <Bubble key={m.id} m={m}>
              {m.cards?.map((c) => (
                <Card key={cardKey(c)} card={c} state={cards[cardKey(c)]} onAct={(body) => act(c, body)} onOpenDeals={onOpenDeals} />
              ))}
            </Bubble>
          ))}
          {busy ? (
            <li className="flex items-center gap-2 text-sm text-muted" role="status">
              <span className="flex gap-1" aria-hidden>
                {[0, 1, 2].map((i) => (
                  <span key={i} className="size-1.5 animate-pulse rounded-full bg-muted" style={{ animationDelay: `${i * 150}ms` }} />
                ))}
              </span>
              {t("typing")}
            </li>
          ) : null}
        </ul>
      </div>

      <div className="border-t border-line p-3">
        {isRunning(run.status) ? (
          <p className="mb-2 flex items-center gap-2 px-1 text-xs text-success">
            <span className="size-1.5 animate-pulse rounded-full bg-success" />
            {ts(run.status)}
          </p>
        ) : null}
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
          {suggestions(run, tc).map((s) => (
            <button
              key={s}
              type="button"
              disabled={busy}
              onClick={() => send(s)}
              className="shrink-0 rounded-full border border-line px-3 py-1 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-fg disabled:opacity-50"
            >
              {s}
            </button>
          ))}
        </div>
        <form onSubmit={(e) => send(text, e)} className="flex items-end gap-2 rounded-2xl border border-line-strong bg-surface p-1.5 focus-within:border-violet">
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
          <button type="submit" disabled={busy || !text.trim()} aria-label={t("send")} className={buttonClass("primary", "size-11 shrink-0 !px-0 disabled:opacity-50")}>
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
