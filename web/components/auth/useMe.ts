"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import type { PublicUser } from "@/lib/auth";

// ---- Connection state, shared by the whole app (the "reconnecting…" bar) ----

let offline = false;
const listeners = new Set<() => void>();
export function setOffline(next: boolean) {
  if (offline === next) return;
  offline = next;
  listeners.forEach((l) => l());
}
/** True while requests to our server fail (network down, server restarting). */
export const useOffline = () =>
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => offline,
    () => false,
  );

/**
 * The signed-in person: undefined while unknown, null when signed out.
 * A network or server error is not "signed out": it retries (2 s, 4 s, … up to 30 s) and the
 * app shows that it's reconnecting, instead of throwing the person to the sign-in page.
 */
export function useMe() {
  const [me, setMe] = useState<PublicUser | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async (attempt: number) => {
      try {
        const r = await fetch("/api/auth/me", { cache: "no-store" });
        if (r.status === 401) {
          if (alive) setMe(null);
          return;
        }
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as { user: PublicUser | null };
        if (!alive) return;
        setOffline(false);
        setMe(d.user);
      } catch {
        if (!alive) return;
        setOffline(true);
        timer = setTimeout(() => load(attempt + 1), Math.min(30_000, 2000 * 2 ** attempt));
      }
    };
    load(0);
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, []);
  return me;
}

/** Where to go to sign in again and come back to exactly this place (path, tab, opened item). */
export const signInAgainUrl = (locale: string) => `/${locale}/login?next=${encodeURIComponent(window.location.pathname + window.location.search)}`;
