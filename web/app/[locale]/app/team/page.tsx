import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { TeamRoom } from "@/components/agency/TeamRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/team">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.team" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function TeamPage({ params }: PageProps<"/[locale]/app/team">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <TeamRoom />;
}
