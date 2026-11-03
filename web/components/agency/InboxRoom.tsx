"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { DecisionView, type DecisionItem } from "@/components/decisions/DecisionView";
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

  const done = async (key: string) => {
    setItems((list) => list?.filter((x) => x.key !== key) ?? null);
    await Promise.all([load(), reload()]);
  };
  const brand = workspace?.kind === "brand";

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{t("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-2 max-w-2xl text-muted">{t("subtitle")}</p>
      </header>

      {items === null ? (
        <div className="h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />
      ) : items.length === 0 ? (
        <p className="card flex items-center gap-3 px-5 py-6 text-muted">
          <CheckIcon className="shrink-0 text-success" width={18} height={18} />
          {t("empty")}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label={t("title")}>
          {items.map((item) => (
            <li key={item.key}>
              <DecisionView item={brand ? { ...item, client: null } : item} onDone={() => done(item.key)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
