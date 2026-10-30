import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ReportScreen } from "@/components/report/PrintReport";

export async function generateMetadata({ params }: PageProps<"/[locale]/share/[token]/report">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "report" });
  return { title: t("kicker"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

/** The client's copy: same limits as their link (prices and results only if the agency allowed them). */
async function Report({ params }: { params: PageProps<"/[locale]/share/[token]/report">["params"] }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("report");
  return <ReportScreen endpoint={`/api/share/${token}`} allowPrices={false} back={{ href: `/${locale}/share/${token}`, label: t("backToPlan") }} />;
}

export default function ClientReportPage({ params }: PageProps<"/[locale]/share/[token]/report">) {
  return (
    <Suspense>
      <Report params={params} />
    </Suspense>
  );
}
