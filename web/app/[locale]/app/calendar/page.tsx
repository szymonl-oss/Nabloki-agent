import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { CalendarRoom } from "@/components/agency/CalendarRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/calendar">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.calendar" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function CalendarPage({ params }: PageProps<"/[locale]/app/calendar">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <CalendarRoom />;
}
