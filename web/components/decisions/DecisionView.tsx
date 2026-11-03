"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { withEdit, type Decision, type DecisionOption } from "@/lib/decisions";
import type { OutreachAction } from "@/lib/outreach/actions";

export type DecisionItem = Decision & { brand?: string; campaign?: string | null; client?: string | null };

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text with amounts, dates and commitments marked, so nothing important is skimmed over. */
export function Marked({ text, marks }: { text: string; marks: string[] }) {
  if (!marks.length) return <>{text}</>;
  const parts = text.split(new RegExp(`(${marks.map(escapeRe).join("|")})`, "g"));
  return (
    <>
      {parts.map((p, i) =>
        marks.includes(p) ? (
          <mark key={i} className="rounded bg-amber-300/25 px-0.5 text-fg">
            {p}
          </mark>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        ),
      )}
    </>
  );
}

export function waitingFor(since: string, now: number, pl: boolean) {
  const h = Math.max(0, Math.floor((now - Date.parse(since)) / 3_600_000));
  if (h < 1) return pl ? "przed chwilą" : "just now";
  if (h < 24) return pl ? `czeka ${h} godz.` : `waiting ${h} h`;
  const d = Math.floor(h / 24);
  return pl ? `czeka ${d} ${d === 1 ? "dzień" : "dni"}` : `waiting ${d} day${d === 1 ? "" : "s"}`;
}

/** Runs the chosen option's actions in order, as the signed-in person. */
export async function runActions(runId: string, actions: OutreachAction[]) {
  for (const a of actions) {
    const res = await fetch(`/api/runs/${runId}/outreach/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(a),
    }).catch(() => null);
    if (!res?.ok) return false;
  }
  return true;
}

/**
 * One decision, fully explained: what exactly is approved, where the agent got it,
 * what each choice does. The person can edit the text first; the edited version is
 * checked again and the remarks are shown (information only, the person decides).
 */
export function DecisionView({ item, onDone, compact = false }: { item: DecisionItem; onDone: () => void; compact?: boolean }) {
  const t = useTranslations("decisions");
  const toast = useToast();
  const pl = useLocale() === "pl";
  // The text being edited belongs to one option; options that share the same text use the edit too.
  const editable = item.options.find((o) => o.edit && o.edit.initial === item.body) ?? item.options.find((o) => o.edit);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editingOption = item.options.find((o) => o.id === editingId) ?? null;
  const editing = editingOption !== null;
  const [text, setText] = useState<string | null>(null);
  const [remarks, setRemarks] = useState<string[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [remember, setRemember] = useState(false);
  const [now] = useState(() => Date.now());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // The person's version goes through the same check as the agent's, a moment after they stop typing.
  useEffect(() => {
    if (text === null || !item.dealId || editingOption?.edit?.field === "text") return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const res = await fetch(`/api/runs/${item.runId}/outreach/check`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dealId: item.dealId, body: text }),
      }).catch(() => null);
      if (res?.ok) setRemarks(((await res.json()) as { flags: string[] }).flags);
    }, 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [text, item.dealId, item.runId, editingOption?.edit?.field]);

  async function choose(option: DecisionOption) {
    const sameText = editingOption?.edit && option.edit && option.edit.initial === editingOption.edit.initial;
    const value = sameText ? text : null;
    if (option.edit?.required && value !== null && !value.trim()) return toast(t("emptyText"), "error");
    setBusy(option.id);
    const actions = withEdit(option, value).map((a) => (remember && a.action === "resolve" && a.decision === "send" ? { ...a, remember: true } : a));
    const ok = await runActions(item.runId, actions);
    setBusy(null);
    if (!ok) return toast(t("error"), "error");
    toast(t("done", { label: option.label }));
    onDone();
  }

  const where = [item.client, item.campaign ?? item.brand].filter(Boolean).join(" · ");
  const recommended = item.recommendation?.option ?? item.options.find((o) => o.tone === "primary")?.id;

  return (
    <article className={`card flex flex-col gap-4 ${compact ? "p-4" : "p-4 sm:p-5"} ${item.flags.length ? "!border-coral/40" : ""}`} aria-label={item.title}>
      <header className="flex flex-col gap-1">
        <p className="flex flex-wrap gap-x-2 text-xs text-subtle">
          {where ? <span>{where}</span> : null}
          <span>{waitingFor(item.since, now, pl)}</span>
          {item.urgent ? <span className="text-coral">{t("urgent")}</span> : null}
        </p>
        <h3 className="text-[17px] font-semibold tracking-tight">{item.title}</h3>
        {item.creator ? (
          <p className="text-sm text-muted">
            {[item.creator.email, item.creator.tier, item.creator.followers ? t("followers", { n: item.creator.followers.toLocaleString(pl ? "pl-PL" : "en-GB") }) : null].filter(Boolean).join(" · ")}
          </p>
        ) : null}
      </header>

      {item.flags.length ? (
        <div role="note" className="rounded-xl border border-coral/30 bg-coral/[0.06] px-3 py-2.5 text-sm">
          <p className="eyebrow text-[10px] !text-coral">{t("flags")}</p>
          <ul className="mt-1 flex list-disc flex-col gap-0.5 pl-4">
            {item.flags.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {item.recommendation ? (
        <p className="rounded-xl border border-violet/30 bg-violet/[0.07] px-3 py-2.5 text-sm">
          <span className="font-medium">{t("recommends")}</span> {item.recommendation.text}
        </p>
      ) : null}

      {item.facts.length ? (
        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          {item.facts.map((f, i) => (
            <div key={`${f.label}-${i}`} className={`rounded-xl border px-3 py-2 ${f.warn ? "border-coral/40 bg-coral/[0.05]" : "border-line bg-white/[0.02]"}`}>
              <dt className="text-xs text-subtle">{f.label}</dt>
              <dd className="mt-0.5 break-words">{f.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {item.body !== null ? (
        <section>
          <p className="eyebrow text-[10px]">{t("what")}</p>
          {item.bodyLabel ? <p className="mt-1 text-xs text-subtle">{item.bodyLabel}</p> : null}
          {editing ? (
            <>
              {editingOption && editingOption.edit?.initial !== item.body ? <p className="mt-2 text-xs text-subtle">{t("editingFor", { label: editingOption.label })}</p> : null}
              <textarea
                value={text ?? ""}
                onChange={(e) => setText(e.target.value)}
                rows={editingOption?.edit?.field === "text" ? 14 : 8}
                aria-label={t("editLabel")}
                className="mt-2 w-full rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-sm leading-relaxed text-fg outline-none focus:border-violet"
              />
              {remarks?.length ? (
                <div role="status" className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/[0.07] px-3 py-2 text-sm">
                  <p className="font-medium">{t("remarks")}</p>
                  <ul className="mt-1 list-disc pl-4">
                    {remarks.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              ) : remarks ? (
                <p role="status" className="mt-2 text-xs text-subtle">
                  {t("noRemarks")}
                </p>
              ) : null}
            </>
          ) : (
            <pre className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap break-words rounded-xl border border-line bg-bg/60 p-3 font-sans text-sm leading-relaxed text-fg/90">
              <Marked text={item.body} marks={item.highlights} />
            </pre>
          )}
          {editable && editable.edit && !editing ? (
            <button
              type="button"
              onClick={() => {
                setEditingId(editable.id);
                setText(editable.edit!.initial);
              }}
              className="mt-2 text-sm text-violet underline-offset-4 hover:underline"
            >
              {t("edit")}
            </button>
          ) : null}
        </section>
      ) : null}

      {item.sources.length ? (
        <details className="group text-sm" open={!compact}>
          <summary className="eyebrow cursor-pointer text-[10px]">{t("sources")}</summary>
          <ul className="mt-2 flex flex-col gap-2">
            {item.sources.map((s, i) => (
              <li key={i} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                <p className="text-xs text-subtle">{s.label}</p>
                <p className="mt-0.5 whitespace-pre-line break-words text-muted">
                  {s.url ? (
                    <a href={s.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
                      {s.text}
                    </a>
                  ) : (
                    s.text
                  )}
                </p>
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      {item.options.length ? (
        <section className="text-sm">
          <p className="eyebrow text-[10px]">{t("effects")}</p>
          <ul className="mt-2 flex flex-col gap-2">
            {item.options.map((o) => (
              <li key={o.id}>
                <span className="font-medium">{o.label}:</span> <span className="text-muted">{o.effects.join(" ")}</span>
                {editing && o.edit && o.edit.initial === editingOption!.edit?.initial ? <span className="text-subtle"> {t("withYourText")}</span> : null}
                {/* A variant with its own text: shown in full, and editable on its own. */}
                {o.edit && item.body !== null && o.edit.initial !== item.body ? (
                  <span className="mt-1 block">
                    <span className="block whitespace-pre-line rounded-lg border border-line bg-bg/60 px-2.5 py-1.5 text-[13px] text-fg/85">
                      <Marked text={o.edit.initial} marks={item.highlights.filter((h) => o.edit!.initial.includes(h))} />
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(o.id);
                        setText(o.edit!.initial);
                      }}
                      className="mt-1 text-[13px] text-violet underline-offset-4 hover:underline"
                    >
                      {t("editThis")}
                    </button>
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {item.canRemember ? (
        <label className="flex items-start gap-2 text-sm text-muted">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="mt-0.5 h-4 w-4 accent-violet" />
          {t("remember")}
        </label>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {item.options.map((o) => (
          <button
            key={o.id}
            type="button"
            disabled={busy !== null}
            onClick={() => choose(o)}
            className={buttonClass(o.id === recommended ? "primary" : "secondary", `h-11 px-4 text-sm disabled:opacity-60 ${o.tone === "danger" ? "!text-coral" : ""}`)}
          >
            {busy === o.id ? "…" : o.label}
          </button>
        ))}
        <Link href={item.href} className={buttonClass("secondary", "h-11 border-transparent px-4 text-sm text-muted")}>
          {t("open")}
        </Link>
      </div>
    </article>
  );
}
