import type { Metadata } from "next";
import { setRequestLocale } from "next-intl/server";
import { InvitesAdmin } from "@/components/app/InvitesAdmin";
import { OwnerDashboard } from "@/components/app/OwnerDashboard";
import { AdminOnly } from "@/components/app/AdminOnly";

export const metadata: Metadata = { title: "Admin · Nabloki", robots: { index: false } };

export default async function AdminPage({ params }: PageProps<"/[locale]/app/admin">) {
  const { locale } = await params;
  setRequestLocale(locale);
  return (
    <AdminOnly>
      <div className="px-4 pt-10 pb-16">
        <OwnerDashboard />
        <div className="mt-16">
          <InvitesAdmin />
        </div>
      </div>
    </AdminOnly>
  );
}
