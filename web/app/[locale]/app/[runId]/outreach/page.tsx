import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { OutreachRoom } from "@/components/outreach/OutreachRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]/outreach">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "outreach" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

async function Room({ params }: { params: PageProps<"/[locale]/app/[runId]/outreach">["params"] }) {
  const { locale, runId } = await params;
  setRequestLocale(locale);
  return <OutreachRoom runId={runId} />;
}

export default function OutreachPage({ params }: PageProps<"/[locale]/app/[runId]/outreach">) {
  return (
    <Suspense fallback={<div className="mx-auto h-40 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />}>
      <Room params={params} />
    </Suspense>
  );
}
