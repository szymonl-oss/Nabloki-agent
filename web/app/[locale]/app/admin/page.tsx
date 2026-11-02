import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { InvitesAdmin } from "@/components/app/InvitesAdmin";
import { WorkspacesAdmin } from "@/components/app/WorkspacesAdmin";

export const metadata: Metadata = { title: "Admin · Nabloki", robots: { index: false } };

export default async function AdminPage({ params }: PageProps<"/[locale]/app/admin">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <div className="px-4 pt-10 pb-16">
      <InvitesAdmin />
      <WorkspacesAdmin />
    </div>
  );
}
