"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DecisionList, DecisionQueue } from "@/components/decisions/DecisionList";
import { buttonClass } from "@/components/ui/Button";
import { estimateMinutes } from "@/lib/decisions";
import type { DecisionItem } from "@/components/decisions/DecisionView";
import { CheckIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";

const REFRESH_MS = 20000;

/** Every decision across the account's campaigns, each fully explained, built to be cleared from a phone. */
export function InboxRoom() {
  const t = useTranslations("agency.inbox");
  const { workspace, reload } = useAgency();
  const [items, setItems] = useState<DecisionItem[] | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/inbox", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setItems(((await res.json()) as { items: DecisionItem[] }).items);
  }, []);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && load();
    tick();
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [load]);

  const params = useSearchParams();
  const [queue, setQueue] = useState(() => params.get("start") === "1" || Boolean(params.get("d")));
  const refresh = async () => {
    await Promise.all([load(), reload()]);
  };
  const brand = workspace?.kind === "brand";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        {queue ? null : <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>}
      </header>

      {items === null ? (
        <div className="h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : items.length === 0 ? (
        <p className="card flex items-center gap-3 px-5 py-6 text-muted">
          <CheckIcon className="shrink-0 text-success" width={18} height={18} />
          {t("empty")}
        </p>
      ) : (
        <>
          {queue ? null : (
            <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <p className="font-medium">
                {t("waiting", { n: items.length })} <span className="text-subtle">· {t("minutes", { n: estimateMinutes(items) })}</span>
              </p>
              <button type="button" onClick={() => setQueue(true)} className={buttonClass("primary", "h-11 px-6 text-sm")}>
                {t("start")}
              </button>
            </div>
          )}
          {queue ? (
            <DecisionQueue items={brand ? items.map((i) => ({ ...i, client: null })) : items} onDone={refresh} startKey={params.get("d")} onExit={() => setQueue(false)} />
          ) : (
            <DecisionList items={brand ? items.map((i) => ({ ...i, client: null })) : items} onDone={refresh} />
          )}
        </>
      )}
    </div>
  );
}
