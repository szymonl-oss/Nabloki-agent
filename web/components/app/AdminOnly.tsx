"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "@/i18n/navigation";
import { useMe } from "@/components/auth/useMe";

/** The platform owner's pages: anyone else goes to Today instead of seeing "403" and load errors. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const me = useMe();
  const router = useRouter();
  const allowed = me?.role === "admin";
  useEffect(() => {
    if (me && !allowed) router.replace("/app");
  }, [me, allowed, router]);
  if (!allowed) return <div aria-busy className="mx-auto mt-10 h-40 max-w-4xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;
  return <>{children}</>;
}
