import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ShareRoom } from "@/components/share/ShareRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/share/[token]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "share" });
  // The token is the only key to this page: keep it out of search engines and Referer headers.
  return { title: t("title"), robots: { index: false, follow: false }, referrer: "no-referrer" };
}

async function Room({ params }: { params: PageProps<"/[locale]/share/[token]">["params"] }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  return <ShareRoom token={token} />;
}

export default function SharePage({ params }: PageProps<"/[locale]/share/[token]">) {
  return (
    <Suspense>
      <Room params={params} />
    </Suspense>
  );
}
