import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { BillingRoom } from "@/components/agency/BillingRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/billing">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.billing" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function BillingPage({ params }: PageProps<"/[locale]/app/billing">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <Suspense>
      <BillingRoom />
    </Suspense>
  );
}
