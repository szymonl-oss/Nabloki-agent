"use client";

import { NotFoundPanel } from "./NotFoundPanel";
import { DownloadLink } from "@/components/ui/DownloadLink";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useRouter } from "@/i18n/navigation";
import type { CreatorNote, RosterEntry } from "@/lib/creators";
import { PlatformIcon } from "@/components/app/PlatformIcon";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAgency } from "./AgencyContext";
import { fieldClass } from "./NewClientForm";

type Info = { notes: CreatorNote[]; tags: string[]; blacklisted: boolean; blacklistReason: string | null };
type Data = { creator: RosterEntry; record: Info; campaigns: { runId: string; campaignId: string; label: string }[] };

export function CreatorDetail({ creatorKey }: { creatorKey: string }) {
  const t = useTranslations("agency.creators");
  const ta = useTranslations("app");
  const to = useTranslations("outreach.board.statuses");
  const locale = useLocale();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [missing, setMissing] = useState(false);
  const [failed, setFailed] = useState(false);
  const [note, setNote] = useState("");
  const [tags, setTags] = useState<string | null>(null);
  const [target, setTarget] = useState("");
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState("");
  const { role } = useAgency();
  const router = useRouter();

  async function erase() {
    const res = await fetch(`/api/creators/${creatorKey}/erase`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm }) });
    if (!res.ok) return toast(t("error"), "error");
    toast(t("gdpr.erased"));
    router.push("/app/creators");
  }

  const load = useCallback(async () => {
    const res = await fetch(`/api/creators/${creatorKey}`, { cache: "no-store" }).catch(() => null);
    if (res?.status === 404) return setMissing(true);
    if (!res?.ok) return setFailed(true);
    setFailed(false);
    setData((await res.json()) as Data);
  }, [creatorKey]);

  useEffect(() => {
    let alive = true;
    const first = () => alive && load();
    first();
    return () => {
      alive = false;
    };
  }, [load]);

  async function patch(body: object, message: string) {
    const res = await fetch(`/api/creators/${creatorKey}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) return toast(t("error"), "error");
    const { record } = (await res.json()) as { record: Info };
    setData((d) => (d ? { ...d, record } : d));
    toast(message);
  }

  async function addNote(e: FormEvent) {
    e.preventDefault();
    if (!note.trim()) return;
    await patch({ note }, t("noteSaved"));
    setNote("");
  }

  async function addToCampaign() {
    const pick = data?.campaigns.find((c) => `${c.runId}:${c.campaignId}` === target);
    if (!pick) return;
    const res = await fetch(`/api/creators/${creatorKey}/add`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ runId: pick.runId, campaignId: pick.campaignId }) });
    const d = (await res.json().catch(() => ({}))) as { error?: string };
    toast(res.ok ? t("added") : t(d.error === "already_in_campaign" ? "alreadyThere" : d.error === "blacklisted" ? "isBlacklisted" : "error"), res.ok ? "ok" : "error");
  }

  if (missing || (failed && !data)) return <NotFoundPanel text={t("notFound")} back={{ href: "/app/creators", label: t("back") }} retry={missing ? undefined : () => load()} />;
  if (!data) return <div className="mx-auto mt-10 h-40 max-w-4xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;
  const { creator: c, record } = data;
  const compact = (n: number) => new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(n);

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6 px-4 pt-10 pb-20 sm:px-8">
      <Link href="/app/creators" className="text-sm text-muted hover:text-fg">
        ← {t("back")}
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="eyebrow">{c.tiers.map((x) => ta(`creator.tiers.${x}`)).join(" / ")} · {c.niches.join(", ")}</p>
          <h1 className="display mt-3 text-[clamp(32px,5vw,52px)]">{c.name}</h1>
          <div className="mt-3 flex flex-wrap gap-2">
            {c.profiles.map((p) => (
              <a key={p.url} href={p.url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1 text-sm text-muted hover:text-fg">
                <PlatformIcon platform={p.platform} size={14} />
                {p.followers ? compact(p.followers) : (p.handle ?? ta(`platforms.${p.platform}`))}
              </a>
            ))}
            {c.email ? <span className="rounded-full border border-line px-3 py-1 text-sm text-muted">{c.email}</span> : null}
          </div>
        </div>
        {record.blacklisted ? <span className="rounded-full border border-coral/40 bg-coral/10 px-3 py-1 text-sm text-coral">{t("blacklisted")}</span> : null}
      </header>

      <section className="card p-5 sm:p-6" aria-labelledby="creator-history">
        <h2 id="creator-history" className="text-lg font-semibold tracking-[-0.01em]">
          {t("history")}
        </h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[620px] text-left text-sm">
            <thead className="border-b border-line text-subtle">
              <tr>
                {(["client", "campaign", "date", "status", "fee", "result"] as const).map((k) => (
                  <th key={k} scope="col" className="py-2 pr-3 font-normal">
                    {t(`table.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...c.appearances].reverse().map((a, i) => (
                <tr key={`${a.runId}-${i}`} className="border-b border-line last:border-0">
                  <td className="py-2.5 pr-3">{a.clientName ?? "—"}</td>
                  <td className="py-2.5 pr-3">
                    <Link href={`/app/${a.runId}${a.dealId ? `?tab=deals&deal=${a.dealId}` : ""}`} className="underline decoration-white/20 underline-offset-4 hover:text-fg">
                      {a.campaignName}
                    </Link>
                  </td>
                  <td className="py-2.5 pr-3 text-muted">{new Date(a.at).toLocaleDateString(locale)}</td>
                  <td className="py-2.5 pr-3 text-muted">{a.dealStatus ? to(a.dealStatus) : a.vote === "up" ? "👍" : a.vote === "down" ? "👎" : t("proposed")}</td>
                  <td className="py-2.5 pr-3 font-mono text-xs">{a.fee ? `${a.fee.amount} ${a.fee.currency}` : "—"}</td>
                  <td className="py-2.5 pr-3 text-muted">{a.label ? t(`labels.${a.label}`) : a.published ? t("published") : "—"}{a.roas ? ` · ROAS ${a.roas}×` : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="creator-add">
        <h2 id="creator-add" className="text-lg font-semibold tracking-[-0.01em]">
          {t("addTitle")}
        </h2>
        <div className="flex flex-wrap gap-2">
          <select value={target} onChange={(e) => setTarget(e.target.value)} aria-label={t("addTitle")} className={`${fieldClass} h-11 max-w-md flex-1`}>
            <option value="">{t("pickCampaign")}</option>
            {data.campaigns.map((x) => (
              <option key={`${x.runId}:${x.campaignId}`} value={`${x.runId}:${x.campaignId}`}>
                {x.label}
              </option>
            ))}
          </select>
          <button type="button" disabled={!target || record.blacklisted} onClick={addToCampaign} className={buttonClass("primary", "")}>
            {t("add")}
          </button>
        </div>
      </section>

      <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="creator-notes">
        <h2 id="creator-notes" className="text-lg font-semibold tracking-[-0.01em]">
          {t("notes")}
        </h2>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("tags")}</span>
          <div className="flex gap-2">
            <input className={`${fieldClass} h-11 flex-1`} value={tags ?? record.tags.join(", ")} onChange={(e) => setTags(e.target.value)} placeholder={t("tagsHint")} />
            <button type="button" onClick={() => patch({ tags: (tags ?? "").split(",") }, t("saved"))} disabled={tags === null} className={buttonClass("secondary", "")}>
              {t("save")}
            </button>
          </div>
        </label>
        <ul className="flex flex-col gap-2">
          {record.notes.map((n) => (
            <li key={n.id} className="rounded-2xl border border-line px-4 py-3 text-sm">
              <p className="text-xs text-subtle">
                {n.by} · {new Date(n.at).toLocaleString(locale)}
              </p>
              <p className="mt-1 whitespace-pre-line">{n.text}</p>
            </li>
          ))}
        </ul>
        <form onSubmit={addNote} className="flex gap-2">
          <label className="sr-only" htmlFor="creator-note">
            {t("addNote")}
          </label>
          <input id="creator-note" className={`${fieldClass} h-11 flex-1`} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} maxLength={2000} />
          <button type="submit" className={buttonClass("secondary")}>
            {t("addNote")}
          </button>
        </form>
      </section>

      <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="creator-gdpr">
        <h2 id="creator-gdpr" className="text-lg font-semibold tracking-[-0.01em]">
          {t("gdpr.title")}
        </h2>
        <p className="text-sm text-muted">{t("gdpr.hint")}</p>
        <div className="flex flex-wrap items-center gap-2">
          <DownloadLink href={`/api/creators/${creatorKey}/export`} fallbackName="creator.json" className={buttonClass("secondary", "h-10 px-4 text-sm")}>
            {t("gdpr.export")}
          </DownloadLink>
          {role === "owner" ? (
            <>
              <input className={`${fieldClass} h-10 max-w-60`} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={t("gdpr.confirmPlaceholder", { name: c.name })} aria-label={t("gdpr.confirmLabel")} />
              <button type="button" disabled={confirm.trim() !== c.name} onClick={erase} className={buttonClass("secondary", "h-10 px-4 text-sm !border-coral/40 !text-coral")}>
                {t("gdpr.erase")}
              </button>
            </>
          ) : null}
        </div>
      </section>

      <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="creator-blacklist">
        <h2 id="creator-blacklist" className="text-lg font-semibold tracking-[-0.01em]">
          {t("blacklistTitle")}
        </h2>
        <p className="text-sm text-muted">{record.blacklisted ? t("blacklistOn", { reason: record.blacklistReason ?? "—" }) : t("blacklistHint")}</p>
        {record.blacklisted ? (
          <button type="button" onClick={() => patch({ blacklisted: false }, t("unblocked"))} className={buttonClass("secondary", "self-start")}>
            {t("unblock")}
          </button>
        ) : (
          <div className="flex flex-wrap gap-2">
            <input className={`${fieldClass} h-11 max-w-md flex-1`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t("reason")} maxLength={500} aria-label={t("reason")} />
            <button type="button" onClick={() => patch({ blacklisted: true, blacklistReason: reason || null }, t("blocked"))} className={buttonClass("secondary", "!border-coral/40 !text-coral")}>
              {t("block")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
