import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ClientRoom } from "@/components/agency/ClientRoom";

export async function generateMetadata({ params }: PageProps<"/[locale]/app/c/[clientId]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "agency.client" });
  return { title: `${t("eyebrow")} · Nabloki`, robots: { index: false } };
}

async function Room({ params }: { params: PageProps<"/[locale]/app/c/[clientId]">["params"] }) {
  const { locale, clientId } = await params;
  setRequestLocale(locale);
  return <ClientRoom clientId={clientId} />;
}

export default function ClientPage({ params }: PageProps<"/[locale]/app/c/[clientId]">) {
  return (
    <Suspense fallback={<div className="mx-auto mt-10 h-40 max-w-4xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />}>
      <Room params={params} />
    </Suspense>
  );
}
