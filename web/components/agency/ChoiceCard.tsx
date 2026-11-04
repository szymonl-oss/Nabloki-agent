"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import type { Run } from "@/lib/agent/schemas";
import type { ChoiceCard as Choice } from "@/lib/chat/schemas";
import { recommendedFor } from "@/lib/kickoff";
import { buttonClass } from "@/components/ui/Button";

export type ChoiceBody = { options: string[]; other?: string | null; skip?: boolean };

/** A question with answers to click (1, 2, 3… · Other · Skip), like a person would ask. */
export function ChoiceCard({ card, run, disabled, onAnswer }: { card: Choice; run: Run; disabled?: boolean; onAnswer: (body: ChoiceBody) => Promise<boolean> }) {
  const t = useTranslations("agency.chat.choice");
  const [picked, setPicked] = useState<Set<string>>(() => new Set(card.target === "campaigns" ? run.campaigns.filter((c) => c.vote === "up").map((c) => c.id) : []));
  const [other, setOther] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const recommended = recommendedFor(card, run.brand);
  const special = new Set(["all", "none"]);

  async function send(body: ChoiceBody) {
    setBusy(true);
    await onAnswer(body);
    setBusy(false);
  }

  if (card.answered) {
    return (
      <div className="rounded-2xl border border-line bg-bg/40 px-3 py-2 text-sm">
        <p className="text-subtle">{card.title}</p>
        <p className="mt-0.5 text-success">✓ {card.answered}</p>
      </div>
    );
  }

  const off = disabled || busy;
  const numbered = card.options.filter((o) => !special.has(o.id));
  return (
    <div className="flex flex-col gap-2 rounded-2xl border border-line-strong bg-bg/60 p-3 text-sm" role="group" aria-label={card.title}>
      <p className="font-medium">{card.title}</p>
      <ul className="flex flex-col gap-1.5">
        {numbered.map((o, i) => {
          const on = picked.has(o.id);
          const rec = recommended === o.id;
          return (
            <li key={o.id}>
              <button
                type="button"
                disabled={off}
                aria-pressed={card.multi ? on : undefined}
                onClick={() => {
                  if (!card.multi) return send({ options: [o.id] });
                  const next = new Set(picked);
                  if (on) next.delete(o.id);
                  else next.add(o.id);
                  setPicked(next);
                }}
                className={`flex w-full items-start gap-2.5 rounded-xl border px-3 py-2 text-left transition-colors disabled:opacity-60 ${on ? "border-violet bg-violet/15" : rec ? "border-violet/50 hover:border-violet" : "border-line hover:border-line-strong"}`}
              >
                <span className="mt-px font-mono text-xs text-subtle">{card.multi ? (on ? "☑" : "☐") : `${i + 1}.`}</span>
                <span className="min-w-0 flex-1">
                  <span className="block">
                    {o.label}
                    {rec ? <span className="ml-2 rounded-full bg-violet/20 px-1.5 py-0.5 text-[11px] text-[#d8ccff]">{t("suggested")}</span> : null}
                  </span>
                  {o.hint ? <span className="mt-0.5 block text-xs text-subtle">{o.hint}</span> : null}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        {card.multi ? (
          <button type="button" disabled={off || picked.size === 0} onClick={() => send({ options: [...picked] })} className={buttonClass("primary", "h-9 px-3 text-sm disabled:opacity-50")}>
            {t("done", { n: picked.size })}
          </button>
        ) : null}
        {card.options
          .filter((o) => special.has(o.id))
          .map((o) => (
            <button key={o.id} type="button" disabled={off} onClick={() => send({ options: [o.id] })} className={buttonClass("secondary", "h-9 px-3 text-sm disabled:opacity-50")}>
              {o.label}
            </button>
          ))}
        {card.other && other === null ? (
          <button type="button" disabled={off} onClick={() => setOther("")} className="h-9 rounded-full px-2 text-muted hover:text-fg">
            {t("other")}
          </button>
        ) : null}
        {card.skip ? (
          <button type="button" disabled={off} onClick={() => send({ options: [], skip: true })} className="ml-auto h-9 rounded-full px-2 text-subtle hover:text-fg">
            {t("skip")}
          </button>
        ) : null}
      </div>
      {other !== null ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (other.trim()) send({ options: card.multi ? [...picked] : [], other: other.trim() });
          }}
          className="flex gap-2"
        >
          <input
            autoFocus
            value={other}
            maxLength={500}
            onChange={(e) => setOther(e.target.value)}
            placeholder={card.target === "campaigns" ? t("otherCampaigns") : t("otherPlaceholder")}
            aria-label={t("other")}
            className="h-9 min-w-0 flex-1 rounded-xl border border-line-strong bg-bg/70 px-3 text-sm text-fg outline-none focus:border-violet"
          />
          <button type="submit" disabled={off || !other.trim()} className={buttonClass("primary", "h-9 px-3 text-sm disabled:opacity-50")}>
            {t("send")}
          </button>
        </form>
      ) : null}
    </div>
  );
}
