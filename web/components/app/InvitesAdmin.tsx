"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import type { Invite } from "@/lib/auth";
import { buttonClass } from "@/components/ui/Button";
import { authField } from "@/components/auth/AuthShell";
import { useCopy } from "@/components/ui/useCopy";

export function InvitesAdmin() {
  const t = useTranslations("auth.admin");
  const copy = useCopy();
  const locale = useLocale();
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [created, setCreated] = useState<{ link: string; sent: boolean } | null>(null);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/invites", { cache: "no-store" });
    if (res.status === 403) return setForbidden(true);
    if (res.ok) setInvites(((await res.json()) as { invites: Invite[] }).invites);
  }, []);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/invites", { cache: "no-store" }).then(async (res) => {
      if (!alive) return;
      if (res.status === 403) setForbidden(true);
      else if (res.ok) setInvites(((await res.json()) as { invites: Invite[] }).invites);
    });
    return () => {
      alive = false;
    };
  }, []);

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email") ?? "").trim();
    const res = await fetch("/api/admin/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email || null, locale, send: f.get("send") === "on" }),
    });
    if (res.ok) {
      const d = (await res.json()) as { link: string; sent: boolean };
      setCreated(d);
      setCopied(false);
      await load();
    }
  }

  if (forbidden) return <p className="py-20 text-center text-muted">403</p>;

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6 pb-24">
      <header>
        <h1 className="display text-[clamp(34px,5vw,52px)]">{t("title")}</h1>
        <p className="mt-3 text-muted">{t("subtitle")}</p>
      </header>

      <form onSubmit={create} className="card flex flex-col gap-4 p-6">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("email")}</span>
          <input name="email" type="email" className={authField} />
          <span className="text-xs text-subtle">{t("emailHint")}</span>
        </label>
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" name="send" className="size-4 accent-[#8b5cf6]" />
          {t("send")}
        </label>
        <button type="submit" className={buttonClass("primary", "self-start")}>
          {t("create")}
        </button>
        {created ? (
          <div className="rounded-2xl border border-success/30 bg-success/10 p-4 text-sm">
            <p className="text-success">{t("link")}</p>
            <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
              <code className="min-w-0 flex-1 break-all rounded-lg bg-bg/60 px-3 py-2 font-mono text-xs text-fg">{created.link}</code>
              <button
                type="button"
                onClick={async () => {
                  if (await copy(created.link)) setCopied(true);
                }}
                className={buttonClass("secondary", "h-9 px-3 text-sm")}
              >
                {copied ? t("copied") : t("copy")}
              </button>
            </div>
            {created.sent ? <p className="mt-2 text-success">{t("sentNote")}</p> : null}
          </div>
        ) : null}
      </form>

      <section className="card p-6" aria-labelledby="invites-title">
        <h2 id="invites-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("list.title")}
        </h2>
        {!invites?.length ? (
          <p className="mt-3 text-sm text-muted">{t("list.empty")}</p>
        ) : (
          <ul className="mt-4 flex flex-col divide-y divide-line">
            {invites.map((i) => (
              <li key={i.code} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
                <span className="font-mono text-fg">{i.code}</span>
                <span className="text-muted">{i.email ?? t("list.anyone")}</span>
                <span className={i.usedBy ? "text-subtle" : "text-success"}>{i.usedBy ? t("list.used", { email: i.usedBy }) : t("list.unused")}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
