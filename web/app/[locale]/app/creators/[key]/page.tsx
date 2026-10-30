import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CreatorDetail } from "@/components/agency/CreatorDetail";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/creators/[key]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.creators" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

async function Detail({ params }: { params: PageProps<"/[locale]/app/creators/[key]">["params"] }) {
  const { locale, key } = await params;
  setRequestLocale(locale);
  return <CreatorDetail creatorKey={key} />;
}

export default function CreatorPage({ params }: PageProps<"/[locale]/app/creators/[key]">) {
  return (
    <Suspense>
      <Detail params={params} />
    </Suspense>
  );
}
