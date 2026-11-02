"use client";

import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/Button";

type Row = { id: string; name: string; kind: "brand" | "agency"; createdAt: string; owner: string | null; verified: boolean; suspendedAt: string | null; campaigns: number; sent: number };

/** Platform admin: every account, to spot and stop abuse of open sign-up. */
export function WorkspacesAdmin() {
  const t = useTranslations("auth.admin.workspaces");
  const locale = useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);

  useEffect(() => {
    let alive = true;
    fetch("/api/admin/workspaces", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { workspaces: Row[] } | null) => alive && d && setRows(d.workspaces))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  async function toggle(row: Row) {
    const res = await fetch("/api/admin/workspaces", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: row.id, suspended: !row.suspendedAt }) });
    if (!res.ok) return;
    const { suspendedAt } = (await res.json()) as { suspendedAt: string | null };
    setRows((all) => all?.map((r) => (r.id === row.id ? { ...r, suspendedAt } : r)) ?? null);
  }

  if (!rows) return null;
  return (
    <section className="mx-auto mt-12 flex max-w-5xl flex-col gap-4" aria-labelledby="ws-admin">
      <h2 id="ws-admin" className="text-2xl font-semibold tracking-tight">
        {t("title")} · {rows.length}
      </h2>
      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-line text-subtle">
            <tr>
              <th scope="col" className="px-4 py-3 font-normal">{t("name")}</th>
              <th scope="col" className="px-4 py-3 font-normal">{t("owner")}</th>
              <th scope="col" className="px-4 py-3 font-normal">{t("created")}</th>
              <th scope="col" className="px-4 py-3 text-right font-normal">{t("campaigns")}</th>
              <th scope="col" className="px-4 py-3 text-right font-normal">{t("sent")}</th>
              <th scope="col" className="px-4 py-3 font-normal">
                <span className="sr-only">{t("actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0">
                <th scope="row" className="px-4 py-3 font-medium">
                  {r.name}
                  <span className="ml-2 rounded-full border border-line-strong px-2 py-0.5 text-[11px] font-normal text-muted">{t(`kinds.${r.kind}`)}</span>
                  {!r.verified ? <span className="ml-1 rounded-full border border-violet/40 px-2 py-0.5 text-[11px] font-normal text-[#d8ccff]">{t("unverified")}</span> : null}
                  {r.suspendedAt ? <span className="ml-1 rounded-full border border-coral/40 px-2 py-0.5 text-[11px] font-normal text-coral">{t("suspended")}</span> : null}
                </th>
                <td className="px-4 py-3 text-muted">{r.owner ?? "—"}</td>
                <td className="px-4 py-3 text-muted">{new Date(r.createdAt).toLocaleDateString(locale)}</td>
                <td className="px-4 py-3 text-right font-mono">{r.campaigns}</td>
                <td className="px-4 py-3 text-right font-mono">{r.sent}</td>
                <td className="px-4 py-3 text-right">
                  <button type="button" onClick={() => toggle(r)} className={buttonClass("secondary", `h-8 px-3 text-xs ${r.suspendedAt ? "" : "!border-coral/40 !text-coral"}`)}>
                    {t(r.suspendedAt ? "unsuspend" : "suspend")}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
