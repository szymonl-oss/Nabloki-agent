import { redirect } from "@/i18n/navigation";

/** Old address: the view is now a tab of the campaign page. */
export default async function LegacyPage({ params }: PageProps<"/[locale]/app/[runId]/results">) {
  const { locale, runId } = await params;
  redirect({ href: `/app/${runId}?tab=results`, locale });
}
