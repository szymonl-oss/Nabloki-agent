import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { Dashboard } from "@/components/agency/Dashboard";

export async function generateMetadata({ params }: PageProps<"/[locale]/app">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.dashboard" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function DashboardPage({ params }: PageProps<"/[locale]/app">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Suspense>
      <Dashboard />
    </Suspense>
  );
}
