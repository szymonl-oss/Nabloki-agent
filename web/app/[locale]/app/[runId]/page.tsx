import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { RunWorkspace } from "@/components/agency/RunWorkspace";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

async function Room({ params }: { params: PageProps<"/[locale]/app/[runId]">["params"] }) {
  const { locale, runId } = await params;
  setRequestLocale(locale);
  return <RunWorkspace runId={runId} />;
}

export default function RunPage({ params }: PageProps<"/[locale]/app/[runId]">) {
  return (
    <Suspense fallback={<div className="m-6 h-40 animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />}>
      <Room params={params} />
    </Suspense>
  );
}
