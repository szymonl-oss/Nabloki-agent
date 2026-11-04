"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import type { Run } from "@/lib/agent/schemas";
import { buttonClass } from "@/components/ui/Button";

export function QuestionsPanel({
  questions,
  onSubmit,
}: {
  questions: NonNullable<Run["questions"]>;
  onSubmit: (answers: { questionId: string; answer: string }[]) => Promise<void>;
}) {
  const t = useTranslations("app.questions");
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const list = questions.items
      .map((q) => ({ questionId: q.id, answer: (answers[q.id] ?? "").trim() }))
      .filter((a) => a.answer);
    if (!list.length) {
      setError(true);
      return;
    }
    setBusy(true);
    await onSubmit(list);
    setBusy(false);
  }

  return (
    <section aria-labelledby="questions-title" className="relative overflow-hidden rounded-[var(--card-radius)] bg-surface-2 p-6 shadow-[0_0_0_1px_rgb(139_92_246/0.5),0_30px_90px_-30px_rgb(139_92_246/0.5)] sm:p-8">
      <p className="eyebrow">{t("eyebrow")}</p>
      <h2 id="questions-title" className="display mt-3 text-[clamp(28px,3.5vw,40px)]">
        {t("title")}
      </h2>
      <p className="mt-3 max-w-2xl text-pretty text-muted">{questions.pattern}</p>

      <form onSubmit={submit} className="mt-8 flex flex-col gap-5">
        {questions.items.map((q, i) => (
          <div key={q.id} className="flex flex-col gap-2">
            <span className="text-[17px] font-medium">
              <span className="mr-2 font-mono text-subtle">{i + 1}.</span>
              {q.question}
            </span>
            {q.options?.length ? (
              <span className="flex flex-wrap gap-2" role="radiogroup" aria-label={q.question}>
                {q.options.map((o, n) => {
                  const on = answers[q.id] === o;
                  return (
                    <button
                      key={o}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => {
                        setAnswers((a) => ({ ...a, [q.id]: on ? "" : o }));
                        setError(false);
                      }}
                      className={`rounded-full border px-3.5 py-2 text-sm transition-colors ${on ? "border-violet bg-violet/15 text-fg" : "border-line text-muted hover:text-fg"}`}
                    >
                      <span className="mr-1.5 font-mono text-xs text-subtle">{n + 1}.</span>
                      {o}
                    </button>
                  );
                })}
              </span>
            ) : null}
            <textarea
              aria-label={q.question}
              rows={q.options?.length ? 1 : 2}
              maxLength={1000}
              value={answers[q.id] ?? ""}
              onChange={(e) => {
                setAnswers((a) => ({ ...a, [q.id]: e.target.value }));
                setError(false);
              }}
              placeholder={q.options?.length ? t("otherPlaceholder") : (q.hint ?? t("answerPlaceholder"))}
              className="w-full rounded-2xl border border-line-strong bg-bg/70 px-4 py-3 text-fg placeholder:text-subtle outline-none focus:border-violet focus:ring-4 focus:ring-violet/20"
            />
          </div>
        ))}
        <div className="flex flex-wrap items-center gap-4">
          <button type="submit" disabled={busy} className={buttonClass("primary", "disabled:opacity-60")}>
            {t("submit")}
          </button>
          {error ? (
            <p role="alert" className="text-sm text-coral">
              {t("needOne")}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  );
}
