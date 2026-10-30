import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CollabsBoard } from "@/components/agency/CollabsBoard";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/collabs">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.collabs" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/app/collabs">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CollabsBoard />;
}
