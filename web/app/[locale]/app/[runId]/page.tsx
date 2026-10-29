import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { CampaignRoom } from "@/components/app/CampaignRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

async function Room({ params }: { params: PageProps<"/[locale]/app/[runId]">["params"] }) {
  const { locale, runId } = await params;
  setRequestLocale(locale);
  return <CampaignRoom runId={runId} />;
}

export default function RunPage({ params }: PageProps<"/[locale]/app/[runId]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-40 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />}>
      <Room params={params} />
    </Suspense>
  );
}
