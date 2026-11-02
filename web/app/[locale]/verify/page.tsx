import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { VerifyEmail } from "@/components/auth/AuthForms";
import { AuthShell } from "@/components/auth/AuthShell";

export async function generateMetadata({ params }: PageProps<"/[locale]/verify">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.verify" });
  // The token is in the link: keep the page out of search engines and Referer headers.
  return { title: `${t("title")} · Nabloki`, robots: { index: false }, referrer: "no-referrer" };
}

export default async function Page({ params }: PageProps<"/[locale]/verify">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth.verify");
  return (
    <AuthShell title={t("title")} subtitle={t("subtitle")}>
      <Suspense>
        <VerifyEmail />
      </Suspense>
    </AuthShell>
  );
}
