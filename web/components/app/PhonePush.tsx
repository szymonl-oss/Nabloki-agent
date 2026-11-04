"use client";

import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/Button";

type State = "unsupported" | "off" | "on" | "denied" | "ios_install" | "hidden";

const keyBytes = (base64: string) => {
  const raw = atob((base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
};
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = () => window.matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Decisions as phone notifications with buttons: one switch, on this device. */
export function PhonePush({ variant }: { variant: "card" | "row" }) {
  const t = useTranslations("app.push");
  const [state, setState] = useState<State>("hidden");
  const [key, setKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      const info = await fetch("/api/push", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!alive || !info?.enabled) return; // not set up on this installation: say nothing
      setKey(info.publicKey);
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return setState(isIos() && !standalone() ? "ios_install" : "unsupported");
      if (Notification.permission === "denied") return setState("denied");
      const reg = await navigator.serviceWorker.register("/sw.js");
      const sub = await reg.pushManager.getSubscription();
      let dismissed = false;
      try {
        dismissed = localStorage.getItem("nabloki-push-card") === "hidden";
      } catch {}
      if (alive) setState(sub ? "on" : variant === "card" && dismissed ? "hidden" : "off");
    })();
    return () => {
      alive = false;
    };
  }, [variant]);

  async function turnOn() {
    if (!key) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") return setState(permission === "denied" ? "denied" : "off");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
      const res = await fetch("/api/push/subscribe", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sub.toJSON()) });
      setState(res.ok ? "on" : "off");
    } finally {
      setBusy(false);
    }
  }

  async function turnOff() {
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => null);
        await sub.unsubscribe();
      }
      setState("off");
    } finally {
      setBusy(false);
    }
  }

  if (state === "hidden" || (variant === "card" && (state === "on" || state === "unsupported" || state === "denied"))) return null;

  const note = state === "ios_install" ? t("ios") : state === "denied" ? t("denied") : state === "unsupported" ? t("unsupported") : state === "on" ? t("onHint") : t("hint");
  const action =
    state === "off" ? (
      <button type="button" onClick={turnOn} disabled={busy} className={buttonClass(variant === "card" ? "primary" : "secondary", "h-10 px-4 text-sm disabled:opacity-60")}>
        {t("turnOn")}
      </button>
    ) : state === "on" ? (
      <button type="button" onClick={turnOff} disabled={busy} className={buttonClass("secondary", "h-10 px-4 text-sm disabled:opacity-60")}>
        {t("turnOff")}
      </button>
    ) : null;

  if (variant === "row") {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">{t("title")}</p>
          <p className="text-sm text-muted">{note}</p>
        </div>
        {action}
      </div>
    );
  }
  return (
    <section aria-labelledby="push-title" className="card flex flex-wrap items-center justify-between gap-3 p-5 sm:p-6">
      <div className="min-w-0 flex-1">
        <h2 id="push-title" className="font-medium">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{note}</p>
      </div>
      <div className="flex items-center gap-3">
        {action}
        <button
          type="button"
          onClick={() => {
            try {
              localStorage.setItem("nabloki-push-card", "hidden");
            } catch {}
            setState("hidden");
          }}
          className="text-sm text-subtle hover:text-fg"
        >
          {t("later")}
        </button>
      </div>
    </section>
  );
}
