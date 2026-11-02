"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { useToast } from "@/components/ui/Toast";
import { useAgency } from "./AgencyContext";
import { HeldFor } from "@/components/outreach/HeldFor";

type Item = {
  key: string;
  runId: string;
  brand: string;
  campaign: string | null;
  client: string | null;
  text: string;
  dealId?: string;
  approve?: { messageId: string; preview: string; heldFor?: string[] };
  questions?: boolean;
};

const REFRESH_MS = 20000;

/** One queue of decisions across every campaign, built to be cleared from a phone. */
export function InboxRoom() {
  const t = useTranslations("agency.inbox");
  const toast = useToast();
  const { workspace, reload } = useAgency();
  const [items, setItems] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/inbox", { cache: "no-store" }).catch(() => null);
    if (res?.ok) setItems(((await res.json()) as { items: Item[] }).items);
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

  async function act(item: Item, action: "approve" | "cancel") {
    setBusy(item.key);
    const res = await fetch(`/api/runs/${item.runId}/outreach/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, messageId: item.approve!.messageId }),
    }).catch(() => null);
    setBusy(null);
    if (!res?.ok) return toast(t("error"), "error");
    toast(t(action === "approve" ? "approved" : "cancelled"));
    setItems((list) => list?.filter((x) => x.key !== item.key) ?? null);
    await Promise.all([load(), reload()]);
  }

  const open = (item: Item) => (item.questions ? `/app/${item.runId}` : item.dealId ? `/app/${item.runId}?tab=deals&deal=${item.dealId}` : `/app/${item.runId}?tab=client`);
  const where = (item: Item) => [workspace?.kind === "brand" ? null : item.client, item.campaign ?? item.brand].filter(Boolean).join(" · ");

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
            <li key={item.key} className="card flex flex-col gap-3 p-4 sm:p-5">
              <p className="text-xs text-subtle">{where(item)}</p>
              <p className="font-medium">{item.questions ? t("questions") : item.text}</p>
              {item.approve?.heldFor?.length ? <HeldFor reasons={item.approve.heldFor} title={t("heldTitle")} /> : null}
              {item.approve ? (
                <p className="max-h-48 overflow-y-auto whitespace-pre-line rounded-xl border border-line bg-bg/60 p-3 text-sm text-muted">{item.approve.preview}</p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {item.approve ? (
                  <>
                    <button type="button" disabled={busy !== null} onClick={() => act(item, "approve")} className={buttonClass("primary", "h-11 px-5 text-sm disabled:opacity-60")}>
                      {t("approve")}
                    </button>
                    <button type="button" disabled={busy !== null} onClick={() => act(item, "cancel")} className={buttonClass("secondary", "h-11 px-4 text-sm disabled:opacity-60")}>
                      {t("cancel")}
                    </button>
                  </>
                ) : null}
                <Link href={open(item)} className={buttonClass("secondary", `h-11 px-4 text-sm ${item.approve ? "border-transparent text-muted" : ""}`)}>
                  {t(item.approve ? "edit" : "open")}
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
