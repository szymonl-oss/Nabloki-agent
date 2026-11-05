"use client";

import { useTranslations } from "next-intl";
import { useState, type ReactNode } from "react";
import { useToast } from "./Toast";

/**
 * A file from our API (export, invoice, CSV, backup). Fetched first, so a failure is a message
 * in the app instead of a page of raw JSON; then saved under the server's file name.
 */
export function DownloadLink({ href, className, children, fallbackName = "download" }: { href: string; className?: string; children: ReactNode; fallbackName?: string }) {
  const t = useTranslations("errors");
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <a
      href={href}
      aria-busy={busy}
      className={`${className ?? ""} ${busy ? "pointer-events-none opacity-60" : ""}`}
      onClick={async (e) => {
        e.preventDefault();
        if (busy) return;
        setBusy(true);
        try {
          const res = await fetch(href, { cache: "no-store" });
          if (!res.ok) throw new Error(String(res.status));
          const name = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(res.headers.get("content-disposition") ?? "")?.[1];
          const url = URL.createObjectURL(await res.blob());
          const a = document.createElement("a");
          a.href = url;
          a.download = name ? decodeURIComponent(name) : fallbackName;
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 10_000);
        } catch {
          toast(t("download"), "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      {children}
    </a>
  );
}
