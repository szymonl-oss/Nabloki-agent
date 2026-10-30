import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ReportScreen } from "@/components/report/PrintReport";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/[runId]/report">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "report" });
  return { title: `${t("kicker")} · Nabloki`, robots: { index: false } };
}

async function Report({ params }: { params: PageProps<"/[locale]/app/[runId]/report">["params"] }) {
  const { locale, runId } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("report");
  return <ReportScreen endpoint={`/api/runs/${runId}/report/client`} allowPrices back={{ href: `/${locale}/app/${runId}`, label: t("backToCampaign") }} />;
}

export default function AgencyReportPage({ params }: PageProps<"/[locale]/app/[runId]/report">) {
  return (
    <Suspense>
      <Report params={params} />
    </Suspense>
  );
}
