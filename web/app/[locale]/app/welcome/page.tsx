import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Welcome } from "@/components/agency/Welcome";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/welcome">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.welcome" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function WelcomePage({ params }: PageProps<"/[locale]/app/welcome">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <Welcome />;
}
