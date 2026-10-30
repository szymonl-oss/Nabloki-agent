import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CreatorsRoom } from "@/components/agency/CreatorsRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/creators">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.creators" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/app/creators">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CreatorsRoom />;
}
