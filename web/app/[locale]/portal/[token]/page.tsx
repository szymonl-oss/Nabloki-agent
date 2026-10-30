import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { PortalRoom } from "@/components/portal/PortalRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/portal/[token]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "portal" });
  // The token is the only key to this page: keep it out of search engines and Referer headers.
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

async function Room({ params }: { params: PageProps<"/[locale]/portal/[token]">["params"] }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  return <PortalRoom token={token} />;
}

export default function PortalPage({ params }: PageProps<"/[locale]/portal/[token]">) {
  return (
    <Suspense>
      <Room params={params} />
    </Suspense>
  );
}
