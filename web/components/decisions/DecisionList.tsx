"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { DecisionView, Marked, type DecisionItem } from "./DecisionView";

type Batch = NonNullable<DecisionItem["batch"]>;

/** Original key inside its campaign (the inbox prefixes keys with the campaign id). */
const ownKey = (item: DecisionItem) => (item.key.startsWith(`${item.runId}:`) ? item.key.slice(item.runId.length + 1) : item.key);

/**
 * Similar decisions reviewed together: every item is listed and can be opened in full
 * or unchecked; one click approves only what stays checked.
 */
function PackView({ batch, items, onDone }: { batch: Batch; items: DecisionItem[]; onDone: () => void }) {
  const t = useTranslations("decisions.packs");
  const toast = useToast();
  const [checked, setChecked] = useState<Set<string>>(() => new Set(items.map((i) => i.key)));
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selected = items.filter((i) => checked.has(i.key));

  async function approve() {
    setBusy(true);
    let done = 0;
    let skipped = 0;
    // One request per campaign; the server checks every item still belongs to this pack.
    for (const runId of new Set(selected.map((i) => i.runId))) {
      const keys = selected.filter((i) => i.runId === runId).map(ownKey);
      const res = await fetch(`/api/runs/${runId}/decisions/batch`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ batch, keys }) }).catch(() => null);
      if (!res?.ok) {
        skipped += keys.length;
        continue;
      }
      const r = (await res.json()) as { done: string[]; skipped: string[] };
      done += r.done.length;
      skipped += r.skipped.length;
    }
    setBusy(false);
    toast(skipped ? t("partly", { done, skipped }) : t("approved", { done }), skipped ? "error" : undefined);
    onDone();
  }

  return (
    <section className="card flex flex-col gap-4 p-4 sm:p-5" aria-label={t(`${batch}.title`)}>
      <header>
        <p className="eyebrow text-[10px]">{t("eyebrow", { n: items.length })}</p>
        <h3 className="mt-1 text-[17px] font-semibold tracking-tight">{t(`${batch}.title`)}</h3>
        <p className="mt-1 text-sm text-muted">{t(`${batch}.what`)}</p>
      </header>
      <ul className="flex flex-col divide-y divide-line rounded-xl border border-line">
        {items.map((item) => (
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
                <p className="text-sm font-medium">{item.title}</p>
                {item.body ? (
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">
                    <Marked text={item.body.replace(/\s+/g, " ").slice(0, 220)} marks={item.highlights} />
                  </p>
                ) : null}
                <button type="button" onClick={() => setOpen(open === item.key ? null : item.key)} className="mt-1 text-sm text-violet underline-offset-4 hover:underline" aria-expanded={open === item.key}>
                  {open === item.key ? t("hide") : t("show")}
                </button>
              </div>
            </div>
            {open === item.key ? <DecisionView item={item} onDone={onDone} compact /> : null}
          </li>
        ))}
      </ul>
      <p className="text-sm text-muted">
        <span className="font-medium text-fg">{t("effects")}</span> {t(`${batch}.effects`)} {t("unchecked")}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy || !selected.length} onClick={approve} className={buttonClass("primary", "h-11 px-5 text-sm disabled:opacity-60")}>
          {busy ? "…" : t("approve", { n: selected.length })}
        </button>
      </div>
    </section>
  );
}

/**
 * The decisions in the order a person works through them: what blocks a creator first,
 * then the packs of routine items, then the rest. A pack needs at least two items.
 */
export function DecisionList({ items, onDone, compact = false }: { items: DecisionItem[]; onDone: () => void; compact?: boolean }) {
  const packs = new Map<Batch, DecisionItem[]>();
  for (const i of items) if (i.batch) packs.set(i.batch, [...(packs.get(i.batch) ?? []), i]);
  for (const [b, list] of packs) if (list.length < 2) packs.delete(b);
  const inPack = new Set([...packs.values()].flat().map((i) => i.key));
  const singles = items.filter((i) => !inPack.has(i.key));
  const urgent = singles.filter((i) => i.urgent);
  const rest = singles.filter((i) => !i.urgent);
  const card = (item: DecisionItem) => (
    <li key={item.key}>
      <DecisionView item={item} onDone={onDone} compact={compact} />
    </li>
  );

  return (
    <ul className={compact ? "grid gap-3 lg:grid-cols-2" : "flex flex-col gap-3"}>
      {urgent.map(card)}
      {(["start", "contracts", "routine"] as Batch[])
        .filter((b) => packs.has(b))
        .map((b) => (
          <li key={`pack-${b}`} className={compact ? "lg:col-span-2" : ""}>
            <PackView batch={b} items={packs.get(b)!} onDone={onDone} />
          </li>
        ))}
      {rest.map(card)}
    </ul>
  );
}
