"use client";

import { ErrorBoundaryView } from "@/components/ui/ErrorBoundaryView";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorBoundaryView error={error} reset={reset} inApp={false} />;
}
