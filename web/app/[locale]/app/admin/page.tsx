import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { InvitesAdmin } from "@/components/app/InvitesAdmin";
import { OwnerDashboard } from "@/components/app/OwnerDashboard";
import { AdminOnly } from "@/components/app/AdminOnly";

export const metadata: Metadata = { title: "Admin · Nabloki", robots: { index: false } };

export default async function AdminPage({ params }: PageProps<"/[locale]/app/admin">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations({ locale, namespace: "agency.team.admin" });
  return (
    <AdminOnly>
      <div className="px-4 pt-10 pb-16">
        {/* The panel opens from Settings; this is the way back. */}
        <Link href="/app/team" className="mx-auto mb-6 block max-w-6xl text-sm text-muted hover:text-fg">
          ← {t("back")}
        </Link>
        <OwnerDashboard />
        <div className="mt-16">
          <InvitesAdmin />
        </div>
      </div>
    </AdminOnly>
  );
}
