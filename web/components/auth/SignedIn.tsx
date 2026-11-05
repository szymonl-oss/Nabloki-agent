"use client";

import { useEffect, useState, type ReactNode } from "react";

let cached: boolean | null = null;
const listeners = new Set<(v: boolean) => void>();
let started = false;

/** Is someone signed in? One quick check per page view, shared by every caller; false when unsure. */
export function useSignedIn() {
  const [signedIn, setSignedIn] = useState<boolean>(cached ?? false);
  useEffect(() => {
    listeners.add(setSignedIn);
    // Already known from an earlier caller: the initial state above has it.
    if (!started) {
      started = true;
      fetch("/api/auth/me", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { user: null }))
        .then((d: { user: unknown }) => {
          cached = Boolean(d.user);
          listeners.forEach((l) => l(cached!));
        })
        .catch(() => {});
    }
    return () => {
      listeners.delete(setSignedIn);
    };
  }, []);
  return signedIn;
}

/** Shows `yes` to a signed-in person, `no` to everyone else (and while it's not known yet). */
export function IfSignedIn({ yes, no }: { yes: ReactNode; no: ReactNode }) {
  return <>{useSignedIn() ? yes : no}</>;
}
