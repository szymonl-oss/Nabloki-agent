import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { RatesRoom } from "@/components/agency/RatesRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/rates">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.rates" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function RatesPage({ params }: PageProps<"/[locale]/app/rates">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <RatesRoom />;
}
