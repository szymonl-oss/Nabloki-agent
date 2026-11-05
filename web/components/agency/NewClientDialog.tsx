"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useToast } from "@/components/ui/Toast";
import type { Client } from "@/lib/workspace";
import { useAgency } from "./AgencyContext";
import { NewClientForm } from "./NewClientForm";

const EVENT = "nabloki:new-client";

/** Opens the "new client" window over whatever screen the person is on. */
export function openNewClient() {
  window.dispatchEvent(new Event(EVENT));
}

/**
 * The "new client" form in a window, so "+" works the same from every screen: right where the
 * person is, focused on the name field, closed with Esc, a click outside or Cancel. After saving:
 * the sidebar list refreshes, a short note, and the new client's page opens.
 */
export function NewClientDialog() {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const router = useRouter();
  const toast = useToast();
  const t = useTranslations("agency.newClient");
  const tb = useTranslations("agency.newBrand");
  const { workspace } = useAgency();
  const brand = workspace?.kind === "brand";

  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(EVENT, show);
    return () => window.removeEventListener(EVENT, show);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    // The page behind stays still while the window is open.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [open]);

  const created = (client: Client) => {
    setOpen(false);
    toast(brand && tb.has("added") ? tb("added") : t("added"));
    router.push(`/app/c/${client.id}`);
  };

  return (
    <AnimatePresence>
      {open ? (
        <div className="fixed inset-0 z-[60] flex items-start justify-center overflow-y-auto px-4 py-[8vh]">
          <motion.button
            type="button"
            aria-label={t("cancel")}
            onClick={() => setOpen(false)}
            className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-client-title"
            initial={reduce ? false : { opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16 }}
            className="relative w-full max-w-2xl rounded-[var(--card-radius)] bg-surface shadow-[0_40px_120px_-30px_rgb(0_0_0/0.9)]"
          >
            <NewClientForm onCancel={() => setOpen(false)} onCreated={created} />
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
