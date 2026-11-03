import type { Metadata } from "next";
import { Suspense } from "react";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { InboxRoom } from "@/components/agency/InboxRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/inbox">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.inbox" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function InboxPage({ params }: PageProps<"/[locale]/app/inbox">) {
  const { locale } = await params;
  setRequestLocale(locale);
  // ?start=1 opens the review queue; ?d=<key> opens it at one decision (links from notifications).
  return (
    <Suspense>
      <InboxRoom />
    </Suspense>
  );
}
