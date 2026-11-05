import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ReportScreen } from "@/components/report/PrintReport";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]/report">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "report" });
  return { title: `${t("kicker")} · Nabloki`, robots: { index: false } };
}

async function Report({ params, searchParams }: Pick<PageProps<"/[locale]/app/[runId]/report">, "params" | "searchParams">) {
  const { locale, runId } = await params;
  const from = (await searchParams).from;
  setRequestLocale(locale);
  const t = await getTranslations("report");
  // Back to the tab the report was opened from (results or client).
  const tab = from === "results" || from === "client" ? `?tab=${from}` : "";
  return <ReportScreen endpoint={`/api/runs/${runId}/report/client`} allowPrices back={{ href: `/${locale}/app/${runId}${tab}`, label: t("backToCampaign") }} />;
}

export default function AgencyReportPage({ params, searchParams }: PageProps<"/[locale]/app/[runId]/report">) {
  return (
    <Suspense>
      <Report params={params} searchParams={searchParams} />
    </Suspense>
  );
}
