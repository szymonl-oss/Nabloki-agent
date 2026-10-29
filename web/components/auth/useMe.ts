"use client";

import { useEffect, useState } from "react";
import type { PublicUser } from "@/lib/auth";

export function useMe() {
  const [me, setMe] = useState<PublicUser | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { user: PublicUser | null }) => alive && setMe(d.user))
      .catch(() => alive && setMe(null));
    return () => {
      alive = false;
    };
  }, []);
  return me;
}
