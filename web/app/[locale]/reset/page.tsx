import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { ResetForm } from "@/components/auth/AuthForms";
import { AuthShell } from "@/components/auth/AuthShell";

export async function generateMetadata({ params }: PageProps<"/[locale]/reset">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "auth.reset" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function Page({ params }: PageProps<"/[locale]/reset">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("auth.reset");
  return (
    <AuthShell title={t("title")}>
      <Suspense>
        <ResetForm />
      </Suspense>
    </AuthShell>
  );
}
