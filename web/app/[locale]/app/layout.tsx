import { NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { AppShell } from "@/components/agency/AppShell";
import Loading from "./loading";

export default async function AppLayout({ children, params }: LayoutProps<"/[locale]/app">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Suspense fallback={<Loading />}>
      {/* All texts again (with the plans and their limits), which public pages leave out. */}
      <NextIntlClientProvider locale={locale}>
        <AppShell>{children}</AppShell>
      </NextIntlClientProvider>
    </Suspense>
  );
}
