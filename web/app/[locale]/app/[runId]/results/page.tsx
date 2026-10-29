import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ResultsRoom } from "@/components/results/ResultsRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]/results">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "results" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

async function Room({ params }: { params: PageProps<"/[locale]/app/[runId]/results">["params"] }) {
  const { locale, runId } = await params;
  setRequestLocale(locale);
  return <ResultsRoom runId={runId} />;
}

export default function ResultsPage({ params }: PageProps<"/[locale]/app/[runId]/results">) {
  return (
    <Suspense fallback={<div className="mx-auto h-40 max-w-6xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />}>
      <Room params={params} />
    </Suspense>
  );
}
