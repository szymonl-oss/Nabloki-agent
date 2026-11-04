"use client";

import { useLocale, useTranslations } from "next-intl";
import { Fragment, useEffect, useRef, useState } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { mainOption, tierLabel, withEdit, type Decision, type DecisionOption } from "@/lib/decisions";
import { useUndo } from "./Undo";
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

/** Runs the chosen option's actions in order, as the signed-in person. Returns the "Undo" token, if any. */
export async function runActions(runId: string, actions: OutreachAction[]): Promise<{ ok: boolean; undo: string | null }> {
  let undo: string | null = null;
  for (const a of actions) {
    const res = await fetch(`/api/runs/${runId}/outreach/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(a),
    }).catch(() => null);
    if (!res?.ok) return { ok: false, undo: null };
    undo = res.headers.get("X-Undo-Token") ?? undo;
  }
  return { ok: true, undo };
}

/** Remembers which option the person chose for this kind of decision (their habits, shown in the settings). */
export function recordHabit(item: DecisionItem, option: DecisionOption) {
  if (!item.habit) return;
  void fetch("/api/habits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ key: item.habit, label: item.habitLabel ?? item.title, option: option.id, optionLabel: option.label }),
  }).catch(() => null);
}

/** The first sentence of what an option does: shown under its button. */
const firstSentence = (effects: string[]) =>
  effects
    .slice(0, 2)
    .map((e) => e.split(/(?<=[.!?])\s/)[0])
    .join(" ");

const typing = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/**
 * One decision in three layers: a sentence and the recommended button (with what it does) first;
 * the other options one click away; the details (full text, numbers, sources, every effect,
 * editing) another click away. With `onDecide` the parent runs the decision (the review queue
 * moves on at once); with `active` the keyboard works: Enter = recommended, N = no, O = other options, S = details.
 */
export function DecisionView({
  item,
  onDone,
  onDecide,
  compact = false,
  active = false,
  startOpen = false,
}: {
  item: DecisionItem;
  onDone: () => void;
  onDecide?: (item: DecisionItem, option: DecisionOption, actions: OutreachAction[]) => void;
  compact?: boolean;
  active?: boolean;
  startOpen?: boolean;
}) {
  const t = useTranslations("decisions");
  const toast = useToast();
  const offerUndo = useUndo();
  const pl = useLocale() === "pl";
  const main = mainOption(item);
  const others = item.options.filter((o) => o.id !== main?.id);
  const [details, setDetails] = useState(startOpen);
  const [showOthers, setShowOthers] = useState(false);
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
    const actions = withEdit(option, value).map((a) => (remember && a.action === "resolve" && a.decision === "send" ? { ...a, remember: true } : a));
    if (onDecide) return onDecide(item, option, actions);
    setBusy(option.id);
    const { ok, undo } = await runActions(item.runId, actions);
    setBusy(null);
    if (!ok) return toast(t("error"), "error");
    recordHabit(item, option);
    if (undo) offerUndo({ runId: item.runId, token: undo, label: t("done", { label: option.label }), onUndone: onDone });
    else toast(t("done", { label: option.label }));
    onDone();
  }

  // Keyboard, for the item in focus of the review queue.
  const chooseRef = useRef(choose);
  chooseRef.current = choose;
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "enter" && main) {
        e.preventDefault();
        void chooseRef.current(main);
      } else if (k === "n") {
        const no = item.options.find((o) => o.tone === "danger");
        if (no) void chooseRef.current(no);
      } else if (k === "s") setDetails((x) => !x);
      else if (k === "o") setShowOthers((x) => !x);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, main, item.options]);

  const where = [item.client, item.campaign ?? item.brand].filter(Boolean).join(" · ");
  const button = (o: DecisionOption, primary: boolean) => (
    <button
      key={o.id}
      type="button"
      disabled={busy !== null}
      onClick={() => choose(o)}
      className={buttonClass(primary ? "primary" : "secondary", `h-11 px-4 text-sm disabled:opacity-60 ${o.tone === "danger" ? "!text-coral" : ""}`)}
    >
      {busy === o.id ? "…" : o.label}
    </button>
  );

  return (
    <article className={`card flex flex-col gap-3 ${compact ? "p-4" : "p-4 sm:p-5"} ${item.flags.length ? "!border-coral/40" : ""}`} aria-label={item.title}>
      <p className="flex flex-wrap gap-x-2 text-xs text-subtle">
        {where ? <span>{where}</span> : null}
        <span>{waitingFor(item.since, now, pl)}</span>
        {item.urgent ? <span className="text-coral">{t("urgent")}</span> : null}
      </p>
      <h3 className="text-[17px] leading-snug font-semibold tracking-[-0.01em]">{item.summary}</h3>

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

      {item.canRemember ? (
        <label className="flex items-start gap-2 text-sm text-muted">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="mt-0.5 h-4 w-4 accent-violet" />
          {t("remember")}
        </label>
      ) : null}

      {main ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            {button(main, true)}
            {others.length ? (
              <button type="button" onClick={() => setShowOthers((x) => !x)} aria-expanded={showOthers} className="h-11 rounded-full px-3 text-sm text-muted hover:text-fg">
                {t("others", { n: others.length })}
              </button>
            ) : null}
            <button type="button" onClick={() => setDetails((x) => !x)} aria-expanded={details} className="h-11 rounded-full px-3 text-sm text-muted hover:text-fg">
              {details ? t("hideDetails") : t("details")}
            </button>
          </div>
          <p className="text-sm text-muted">
            {firstSentence(main.effects)}
            {editing && main.edit && editingOption?.edit?.initial === main.edit.initial ? ` ${t("withYourText")}` : ""}
          </p>
        </div>
      ) : (
        <Link href={item.href} className={buttonClass("primary", "h-11 self-start px-4 text-sm")}>
          {t("open")}
        </Link>
      )}

      {showOthers && others.length ? (
        <ul className="flex flex-col gap-2 border-t border-line pt-3">
          {others.map((o) => (
            <li key={o.id} className="flex flex-col gap-1">
              <div>{button(o, false)}</div>
              <p className="text-sm text-muted">{firstSentence(o.effects)}</p>
            </li>
          ))}
        </ul>
      ) : null}

      {details ? (
        <div className="flex flex-col gap-4 border-t border-line pt-4">
          {item.creator ? (
            <p className="text-sm text-muted">
              {[item.creator.email, `${pl ? "konto" : "account"} ${tierLabel(item.creator.tier, pl)}`, item.creator.followers ? t("followers", { n: item.creator.followers.toLocaleString(pl ? "pl-PL" : "en-GB") }) : null].filter(Boolean).join(" · ")}
            </p>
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
              {item.translation && !editing ? (
                <div className="mt-2 rounded-xl border border-violet/30 bg-violet/[0.06] p-3 text-sm">
                  <p className="text-xs text-subtle">{item.translation.note}</p>
                  {item.translation.text ? <p className="mt-1 whitespace-pre-wrap break-words leading-relaxed">{item.translation.text}</p> : null}
                </div>
              ) : null}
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
            <section className="text-sm">
              <p className="eyebrow text-[10px]">{t("sources")}</p>
              <ul className="mt-2 flex flex-col gap-2">
                {item.sources.map((src, i) => (
                  <li key={i} className="rounded-xl border border-line bg-white/[0.02] px-3 py-2">
                    <p className="text-xs text-subtle">{src.label}</p>
                    <p className="mt-0.5 whitespace-pre-line break-words text-muted">
                      {src.url ? (
                        <a href={src.url} target="_blank" rel="noreferrer noopener" className="underline underline-offset-4">
                          {src.text}
                        </a>
                      ) : (
                        src.text
                      )}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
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

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link href={item.href} className="text-sm text-muted underline-offset-4 hover:underline">
              {t("open")}
            </Link>
            <ReportProblem item={item} />
          </div>
        </div>
      ) : null}
    </article>
  );
}

/** "Something's wrong here": what the agent got wrong goes to the Nabloki team with what the card showed. */
function ReportProblem({ item }: { item: Decision }) {
  const t = useTranslations("decisions.report");
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  if (state === "sent") return <p className="text-xs text-success">{t("thanks")}</p>;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="text-xs text-subtle underline-offset-4 hover:text-fg hover:underline">
        {t("open")}
      </button>
    );
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setState("busy");
        const res = await fetch("/api/feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ runId: item.runId, dealId: item.dealId, decisionKey: item.key, title: item.title, excerpt: `${item.summary}\n${(item.body ?? "").slice(0, 1500)}`, note }),
        }).catch(() => null);
        setState(res?.ok ? "sent" : "error");
      }}
    >
      <label className="flex flex-col gap-1 text-sm text-muted">
        {t("label")}
        <textarea required minLength={3} maxLength={2000} rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("placeholder")} className="rounded-xl border border-line-strong bg-bg/70 px-3 py-2 text-sm text-fg outline-none focus:border-violet" />
      </label>
      <div className="flex items-center gap-3">
        <button type="submit" disabled={state === "busy" || note.trim().length < 3} className="rounded-full border border-line-strong px-4 py-1.5 text-sm disabled:opacity-50">
          {t("send")}
        </button>
        <button type="button" onClick={() => setOpen(false)} className="text-sm text-muted">
          {t("cancel")}
        </button>
        {state === "error" ? <span className="text-sm text-coral">{t("error")}</span> : null}
      </div>
    </form>
  );
}
