"use client";

import { openNewClient } from "./NewClientDialog";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import type { RunSummary } from "@/lib/summary";
import { useAgency } from "./AgencyContext";

type Item = { id: string; group: "go" | "clients" | "campaigns"; label: string; hint?: string; href: string };

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ł/g, "l");
const host = (url: string) => url.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** True when a key press belongs to a text field, so global shortcuts stay out of the way. */
export const typingIn = (e: KeyboardEvent) => {
  const el = e.target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)));
};

/** ⌘K / Ctrl+K: jump to any client or campaign. "?" shows the keyboard shortcuts. */
export function CommandPalette({ open, onOpenChange }: { open: "palette" | "help" | null; onOpenChange: (v: "palette" | "help" | null) => void }) {
  const t = useTranslations("agency.palette");
  const router = useRouter();
  const reduce = useReducedMotion();
  const { clients, workspace } = useAgency();
  const brand = workspace?.kind === "brand";
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [runs, setRuns] = useState<RunSummary[]>([]);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onOpenChange(open === "palette" ? null : "palette");
      } else if (e.key === "Escape" && open) onOpenChange(null);
      else if (e.key === "?" && !typingIn(e) && !open) onOpenChange("help");
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  // Campaigns are loaded when the palette opens, so the list is always current.
  useEffect(() => {
    if (open !== "palette") return;
    let alive = true;
    fetch("/api/runs", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { runs: [] }))
      .then((d: { runs: RunSummary[] }) => alive && setRuns(d.runs))
      .catch(() => {});
    requestAnimationFrame(() => input.current?.focus());
    return () => {
      alive = false;
    };
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const name = (id: string | null) => clients?.find((c) => c.id === id)?.name;
    const all: Item[] = [
      { id: "dash", group: "go", label: t("dashboard"), href: "/app" },
      { id: "inbox", group: "go", label: t("inbox"), href: "/app/inbox" },
      { id: "collabs", group: "go", label: t("collabs"), href: "/app/collabs" },
      { id: "creators", group: "go", label: t("creators"), href: "/app/creators" },
      { id: "calendar", group: "go", label: t("calendar"), href: "/app/calendar" },
      { id: "payments", group: "go", label: t("payments"), href: "/app/payments" },
      { id: "rates", group: "go", label: t("rates"), href: "/app/rates" },
      ...(brand ? [] : [{ id: "new", group: "go" as const, label: t("newClient"), href: "/app?new=1" }]),
      { id: "team", group: "go", label: t("team"), href: "/app/team" },
      ...(clients ?? []).map((c) => ({ id: `c-${c.id}`, group: "clients" as const, label: c.name, hint: host(c.url), href: `/app/c/${c.id}` })),
      ...runs.map((r) => ({
        id: `r-${r.id}`,
        group: "campaigns" as const,
        label: r.brief.split("\n")[0] || r.brand || host(r.url),
        hint: [name(r.clientId), r.brand].filter(Boolean).join(" · "),
        href: `/app/${r.id}`,
      })),
    ];
    const q = norm(query.trim());
    if (!q) return all.slice(0, 30);
    return all.filter((i) => norm(`${i.label} ${i.hint ?? ""}`).includes(q)).slice(0, 30);
  }, [clients, runs, query, t, brand]);

  const close = useCallback(() => {
    onOpenChange(null);
    setQuery("");
    setActive(0);
  }, [onOpenChange]);

  const go = (item: Item | undefined) => {
    if (!item) return;
    close();
    // "New client" opens the window where the person is, like "+" in the sidebar.
    if (item.id === "new") return openNewClient();
    router.push(item.href);
  };

  const groups = (["go", "clients", "campaigns"] as const).map((g) => ({ g, list: items.filter((i) => i.group === g) })).filter((x) => x.list.length);
  const shortcuts: [string, string][] = [
    ["⌘K / Ctrl K", t("keys.palette")],
    ["/", t("keys.chat")],
    ["Alt 1–4", t("keys.tabs")],
    ["Enter", t("keys.send")],
    ["Shift Enter", t("keys.newline")],
    ["Esc", t("keys.close")],
    ["?", t("keys.help")],
  ];

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
          <motion.button
            type="button"
            aria-label={t("close")}
            onClick={close}
            className="absolute inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={open === "palette" ? t("label") : t("helpTitle")}
            initial={reduce ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="relative w-full max-w-xl overflow-hidden rounded-3xl border border-line-strong bg-surface shadow-[0_40px_120px_-30px_rgb(0_0_0/0.9)]"
          >
            {open === "palette" ? (
              <>
                <input
                  ref={input}
                  value={query}
                  onChange={(e) => (setQuery(e.target.value), setActive(0))}
                  onKeyDown={(e) => {
                    if (e.key === "ArrowDown") {
                      e.preventDefault();
                      setActive((a) => Math.min(a + 1, items.length - 1));
                    } else if (e.key === "ArrowUp") {
                      e.preventDefault();
                      setActive((a) => Math.max(a - 1, 0));
                    } else if (e.key === "Enter") {
                      e.preventDefault();
                      go(items[active]);
                    }
                  }}
                  placeholder={t("placeholder")}
                  aria-label={t("label")}
                  role="combobox"
                  aria-expanded="true"
                  aria-controls="palette-list"
                  aria-activedescendant={items[active] ? `pal-${items[active].id}` : undefined}
                  className="h-14 w-full border-b border-line bg-transparent px-5 text-[17px] text-fg placeholder:text-subtle outline-none"
                />
                <div id="palette-list" role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
                  {items.length === 0 ? <p className="px-3 py-6 text-center text-sm text-muted">{t("empty")}</p> : null}
                  {groups.map(({ g, list }) => (
                    <div key={g} className="py-1">
                      <p className="eyebrow px-3 py-1.5 text-[10px]">{t(`groups.${g}`)}</p>
                      {list.map((item) => {
                        const index = items.indexOf(item);
                        return (
                          <button
                            key={item.id}
                            id={`pal-${item.id}`}
                            type="button"
                            role="option"
                            aria-selected={index === active}
                            onMouseEnter={() => setActive(index)}
                            onClick={() => go(item)}
                            className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm ${index === active ? "bg-white/[0.08] text-fg" : "text-muted"}`}
                          >
                            <span className="truncate">{item.label}</span>
                            {item.hint ? <span className="shrink-0 truncate text-xs text-subtle">{item.hint}</span> : null}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
                <p className="border-t border-line px-5 py-2.5 text-xs text-subtle">{t("footer")}</p>
              </>
            ) : (
              <div className="p-6">
                <h2 className="text-lg font-semibold tracking-[-0.01em]">{t("helpTitle")}</h2>
                <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 text-sm">
                  {shortcuts.map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt>
                        <kbd className="rounded-md border border-line-strong bg-bg/60 px-2 py-0.5 font-mono text-xs">{k}</kbd>
                      </dt>
                      <dd className="text-muted">{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
