import { Suspense } from "react";
import { AppShell } from "@/components/agency/AppShell";

export default function AppLayout({ children }: LayoutProps<"/[locale]/app">) {
  return (
    <Suspense>
      <AppShell>{children}</AppShell>
    </Suspense>
  );
}
