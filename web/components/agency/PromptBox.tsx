"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { ArrowRightIcon } from "@/components/ui/icons";

/** "Describe the campaign": starts a new campaign whose first chat message is the prompt. */
export function PromptBox({ clientId, clientName, onStarted }: { clientId: string; clientName: string; onStarted?: () => Promise<void> }) {
  const t = useTranslations("agency.prompt");
  const locale = useLocale();
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const examples = t.raw("examples") as string[];

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    const prompt = text.trim();
    if (prompt.length < 3) {
      setError(t("errors.empty"));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch("/api/runs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientId, brief: prompt, locale, ui: locale, fromPrompt: true }),
    });
    const data = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
    if (res.ok && data.id) {
      await onStarted?.();
      router.push(`/app/${data.id}`);
      return;
    }
    setBusy(false);
    setError(t(["rate_limited", "read_only", "unverified", "trial_limit"].includes(data.error ?? "") ? `errors.${data.error}` : "errors.generic"));
  }

  function onKeyDown(e: KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) submit();
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      <label htmlFor="campaign-prompt" className="text-sm text-muted">
        {t("label", { client: clientName })}
      </label>
      <div className="rounded-[26px] border border-line-strong bg-surface p-2 shadow-[0_30px_90px_-30px_rgb(139_92_246/0.5)] focus-within:border-violet">
        <textarea
          id="campaign-prompt"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKeyDown}
          rows={4}
          maxLength={4000}
          placeholder={t("placeholder")}
          aria-describedby="prompt-error"
          className="block w-full resize-none bg-transparent px-3 py-2 text-[17px] text-fg placeholder:text-subtle outline-none"
        />
        <div className="flex items-center justify-between gap-3 px-1 pt-1">
          <span className="hidden text-xs text-subtle sm:inline">{t("hint")}</span>
          <button type="submit" disabled={busy} className={buttonClass("primary", "ml-auto h-11 px-5 disabled:opacity-60")}>
            {busy ? t("submitting") : t("submit")}
            {!busy ? <ArrowRightIcon /> : null}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {examples.map((ex) => (
          <button
            key={ex}
            type="button"
            onClick={() => setText(ex)}
            className="rounded-full border border-line px-3 py-1.5 text-left text-sm text-muted transition-colors hover:border-line-strong hover:text-fg"
          >
            {ex}
          </button>
        ))}
      </div>
      <p id="prompt-error" role="status" className="min-h-5 text-sm text-coral">
        {error}
      </p>
    </form>
  );
}
