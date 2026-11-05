"use client";

import { useTranslations } from "next-intl";
import { useCallback } from "react";
import { useToast } from "./Toast";

/** Puts text on the clipboard; falls back to the old copy command where the browser refuses. */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission refused or no focus: try the fallback below.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch {
    return false;
  }
}

/**
 * Copy with feedback: the given confirmation when it worked, otherwise a clear message
 * so the person knows to copy by hand instead of thinking it worked.
 */
export function useCopy() {
  const t = useTranslations("errors");
  const toast = useToast();
  return useCallback(
    async (text: string, done?: string) => {
      const copied = await copyText(text);
      if (copied) {
        if (done) toast(done);
      } else toast(t("copy"), "error");
      return copied;
    },
    [t, toast],
  );
}
