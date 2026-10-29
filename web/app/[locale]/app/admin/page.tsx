import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { InvitesAdmin } from "@/components/app/InvitesAdmin";

export const metadata: Metadata = { title: "Admin · Nabloki", robots: { index: false } };

export default async function AdminPage({ params }: PageProps<"/[locale]/app/admin">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return <InvitesAdmin />;
}
