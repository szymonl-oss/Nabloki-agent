"use client";

import { ErrorBoundaryView } from "@/components/ui/ErrorBoundaryView";

// Inside the app the menu stays: only the page area shows the error.
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <ErrorBoundaryView error={error} reset={reset} inApp />;
}
