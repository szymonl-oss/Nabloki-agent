"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { estimateMinutes, type DecisionOption } from "@/lib/decisions";
import type { OutreachAction } from "@/lib/outreach/actions";
import { DecisionView, Marked, recordHabit, runActions, type DecisionItem } from "./DecisionView";
import { UndoProvider, useUndo } from "./Undo";

type Batch = NonNullable<DecisionItem["batch"]>;
export type Entry = { kind: "single"; key: string; item: DecisionItem } | { kind: "pack"; key: string; batch: Batch; items: DecisionItem[] };

/** Original key inside its campaign (the inbox prefixes keys with the campaign id). */
const ownKey = (item: DecisionItem) => (item.key.startsWith(`${item.runId}:`) ? item.key.slice(item.runId.length + 1) : item.key);

/** Something in the item asks for a closer look: a flag from the check or a number marked as a warning. */
const doubtful = (i: DecisionItem) => i.flags.length > 0 || i.facts.some((f) => f.warn);

/**
 * The order a person works through decisions: what blocks a creator first, then the packs
 * of routine items (at least two), then the rest.
 */
export function arrange(items: DecisionItem[]): Entry[] {
  const packs = new Map<Batch, DecisionItem[]>();
  for (const i of items) if (i.batch) packs.set(i.batch, [...(packs.get(i.batch) ?? []), i]);
  for (const [b, list] of packs) if (list.length < 2) packs.delete(b);
  const inPack = new Set([...packs.values()].flat().map((i) => i.key));
  const singles = items.filter((i) => !inPack.has(i.key));
  const single = (item: DecisionItem): Entry => ({ kind: "single", key: item.key, item });
  return [
    ...singles.filter((i) => i.urgent).map(single),
    ...(["start", "contracts", "payments", "routine"] as Batch[]).filter((b) => packs.has(b)).map((b): Entry => ({ kind: "pack", key: `pack:${b}`, batch: b, items: packs.get(b)! })),
    ...singles.filter((i) => !i.urgent).map(single),
  ];
}

/**
 * Similar decisions reviewed together. The sure ones come first and are checked; anything the
 * check or the numbers flag comes last, unchecked, with the reason. One click approves what's checked.
 */
function PackView({ batch, items, onDone, onApproved }: { batch: Batch; items: DecisionItem[]; onDone: () => void; onApproved?: () => void }) {
  const t = useTranslations("decisions.packs");
  const toast = useToast();
  const offerUndo = useUndo();
  const ordered = useMemo(() => [...items].sort((a, b) => Number(doubtful(a)) - Number(doubtful(b))), [items]);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(items.filter((i) => !doubtful(i)).map((i) => i.key)));
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = ordered.filter((i) => checked.has(i.key));

  async function approve() {
    setBusy(true);
    let done = 0;
    let skipped = 0;
    let undo: { runId: string; token: string } | null = null;
    // One request per campaign; the server checks every item still belongs to this pack.
    for (const runId of new Set(selected.map((i) => i.runId))) {
      const keys = selected.filter((i) => i.runId === runId).map(ownKey);
      const res = await fetch(`/api/runs/${runId}/decisions/batch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batch, keys }) }).catch(() => null);
      if (!res?.ok) {
        skipped += keys.length;
        continue;
      }
      const r = (await res.json()) as { done: string[]; skipped: string[]; undo: string | null };
      done += r.done.length;
      skipped += r.skipped.length;
      if (r.undo) undo = { runId, token: r.undo };
    }
    setBusy(false);
    if (skipped) toast(t("partly", { done, skipped }), "error");
    // Undo covers one campaign's pack (the usual case: a brand has one campaign at a time).
    else if (undo && new Set(selected.map((i) => i.runId)).size === 1) offerUndo({ ...undo, label: t("approved", { done }), onUndone: onDone });
    else toast(t("approved", { done }));
    (onApproved ?? onDone)();
  }

  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5" aria-label={t(`${batch}.title`)}>
      <header>
        <p className="eyebrow text-[10px]">{t("eyebrow", { n: items.length })}</p>
        <h3 className="mt-1 text-[17px] font-semibold tracking-tight">{t(`${batch}.title`)}</h3>
        <p className="mt-1 text-sm text-muted">{t(`${batch}.what`)}</p>
      </header>
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
        {ordered.map((item) => (
          <li key={item.key} className="flex flex-col gap-2 px-3 py-3">
            <div className="flex items-start gap-3">
              <input
                type="checkbox"
                checked={checked.has(item.key)}
                onChange={(e) => {
                  const next = new Set(checked);
                  if (e.target.checked) next.add(item.key);
                  else next.delete(item.key);
                  setChecked(next);
                }}
                aria-label={item.title}
                className="mt-1 h-5 w-5 shrink-0 accent-violet"
              />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{item.summary}</p>
                {doubtful(item) ? (
                  <p className="mt-0.5 text-sm text-coral">
                    {t("doubt")} {[...item.flags, ...item.facts.filter((f) => f.warn).map((f) => `${f.label}: ${f.value}`)].slice(0, 2).join(" · ")}
                  </p>
                ) : item.body ? (
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">
                    <Marked text={(item.translation?.text ?? item.body).replace(/\s+/g, " ").slice(0, 220)} marks={item.translation?.text ? [] : item.highlights} />
                  </p>
                ) : null}
                <button type="button" onClick={() => setOpen(open === item.key ? null : item.key)} className="mt-1 text-sm text-violet underline-offset-4 hover:underline" aria-expanded={open === item.key}>
                  {open === item.key ? t("hide") : t("show")}
                </button>
              </div>
            </div>
            {open === item.key ? <DecisionView item={item} onDone={onDone} compact startOpen /> : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        <span className="font-medium text-fg">{t("effects")}</span> {t(`${batch}.effects`)} {t("unchecked")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !selected.length} onClick={approve} className={buttonClass("primary", "h-11 px-5 text-sm disabled:opacity-60")}>
          {busy ? "…" : t(batch === "payments" ? "paid" : "approve", { n: selected.length })}
        </button>
      </div>
    </section>
  );
}

function ListInner({ items, onDone, compact }: { items: DecisionItem[]; onDone: () => void; compact: boolean }) {
  return (
    <ul className={compact ? "grid gap-3 lg:grid-cols-2" : "flex flex-col gap-3"}>
      {arrange(items).map((e) =>
        e.kind === "single" ? (
          <li key={e.key}>
            <DecisionView item={e.item} onDone={onDone} compact={compact} />
          </li>
        ) : (
          <li key={e.key} className={compact ? "lg:col-span-2" : ""}>
            <PackView batch={e.batch} items={e.items} onDone={onDone} />
          </li>
        ),
      )}
    </ul>
  );
}

/** All decisions as a list, in working order, with "Undo" after each one. */
export function DecisionList({ items, onDone, compact = false }: { items: DecisionItem[]; onDone: () => void; compact?: boolean }) {
  return (
    <UndoProvider>
      <ListInner items={items} onDone={onDone} compact={compact} />
    </UndoProvider>
  );
}

/**
 * "Start": one decision at a time. Deciding moves on at once while the action runs in the
 * background (a failure brings the item back); → skips to the end; a counter shows what's left.
 */
function QueueInner({ items, onDone, startKey, onExit }: { items: DecisionItem[]; onDone: () => void; startKey?: string | null; onExit: () => void }) {
  const t = useTranslations("decisions.queue");
  const toast = useToast();
  const offerUndo = useUndo();
  // Derived each render: the working order, without what's handled, skipped items at the end.
  const [start] = useState(startKey ?? null);
  const [handled, setHandled] = useState<Set<string>>(() => new Set());
  const [deferred, setDeferred] = useState<string[]>([]);
  const [done, setDone] = useState(0);
  const arranged = useMemo(() => arrange(items), [items]);
  const entries = useMemo(() => new Map(arranged.map((e) => [e.key, e])), [arranged]);
  const left = useMemo(() => {
    let keys = arranged.map((e) => e.key);
    const at = start ? keys.findIndex((k) => k === start || k.endsWith(`:${start}`)) : -1;
    if (at > 0) keys = [...keys.slice(at), ...keys.slice(0, at)];
    keys = keys.filter((k) => !handled.has(k));
    const later = deferred.filter((k) => keys.includes(k));
    return [...keys.filter((k) => !later.includes(k)), ...later].map((k) => entries.get(k)!);
  }, [arranged, entries, start, handled, deferred]);
  const current = left[0] ?? null;
  const minutes = estimateMinutes(left.flatMap((e) => (e.kind === "pack" ? e.items : [e.item])));

  const finish = (key: string) => setHandled((h) => new Set(h).add(key));
  const skip = (key: string) => setDeferred((d) => [...d.filter((k) => k !== key), key]);

  async function decide(item: DecisionItem, option: DecisionOption, actions: OutreachAction[]) {
    const key = item.key;
    finish(key);
    setDone((n) => n + 1);
    const { ok, undo } = await runActions(item.runId, actions);
    if (!ok) {
      setHandled((h) => {
        const n = new Set(h);
        n.delete(key);
        return n;
      });
      setDone((n) => n - 1);
      return toast(t("failed", { label: option.label }), "error");
    }
    recordHabit(item, option);
    if (undo) offerUndo({ runId: item.runId, token: undo, label: `${option.label}: ${item.creator?.name ?? ""}`.replace(/: $/, ""), onUndone: onDone });
    onDone();
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return;
      if (e.key === "ArrowRight" && current) skip(current.key);
      if (e.key === "Escape") onExit();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, onExit]);

  if (!current) {
    return (
      <div className="card flex flex-col items-start gap-3 p-6">
        <p className="text-lg font-semibold">{t("allDone", { n: done })}</p>
        <button type="button" onClick={onExit} className={buttonClass("secondary", "h-11 px-4 text-sm")}>
          {t("back")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="font-medium">
          {t("progress", { done: done + 1, total: done + left.length })} <span className="text-subtle">· {t("minutes", { n: minutes })}</span>
        </p>
        <div className="flex gap-1">
          <button type="button" onClick={() => skip(current.key)} className="h-9 rounded-full px-3 text-muted hover:text-fg">
            {t("skip")}
          </button>
          <button type="button" onClick={onExit} className="h-9 rounded-full px-3 text-muted hover:text-fg">
            {t("list")}
          </button>
        </div>
      </div>
      <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]" aria-hidden>
        <div className="h-full bg-violet transition-all" style={{ width: `${Math.round((done / Math.max(1, done + left.length)) * 100)}%` }} />
      </div>
      {current.kind === "single" ? (
        <DecisionView key={current.key} item={current.item} onDone={onDone} onDecide={decide} active />
      ) : (
        <PackView
          key={current.key}
          batch={current.batch}
          items={current.items}
          onDone={onDone}
          onApproved={() => {
            finish(current.key);
            setDone((n) => n + 1);
            onDone();
          }}
        />
      )}
      <p className="hidden text-xs text-subtle sm:block">{t("keys")}</p>
    </div>
  );
}

export function DecisionQueue(props: { items: DecisionItem[]; onDone: () => void; startKey?: string | null; onExit: () => void }) {
  return (
    <UndoProvider>
      <QueueInner {...props} />
    </UndoProvider>
  );
}
