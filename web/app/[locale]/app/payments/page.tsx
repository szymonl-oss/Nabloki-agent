import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { PaymentsBoard } from "@/components/agency/PaymentsBoard";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/payments">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.payments" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/app/payments">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <PaymentsBoard />;
}
