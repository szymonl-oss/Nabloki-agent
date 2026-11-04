import { useTranslations } from "next-intl";
import { CheckIcon, XIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";

type Row = { dashboard: string; agent: string };

export function VsDashboard() {
  const t = useTranslations("vs");
  const rows = t.raw("rows") as Row[];

  return (
    <section className="border-y border-line bg-white/[0.015] px-4 py-24 sm:py-32">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} align="left" />

        <Reveal delay={0.1} className="card mt-14 overflow-hidden">
          <div className="hidden grid-cols-2 border-b border-line md:grid">
            <p className="eyebrow px-8 py-5">{t("dashboardLabel")}</p>
            <p className="eyebrow border-l border-line px-8 py-5 !text-fg">{t("agentLabel")}</p>
          </div>
          <ul>
            {rows.map((row, i) => (
              <li key={i} className="grid border-b border-line last:border-b-0 md:grid-cols-2">
                <p className="flex items-start gap-3 px-6 pt-5 pb-2 text-muted md:px-8 md:py-6">
                  <XIcon className="mt-0.5 shrink-0 text-subtle" />
                  <span className="line-through decoration-white/20">{row.dashboard}</span>
                </p>
                <p className="flex items-start gap-3 px-6 pb-5 pt-2 text-fg md:border-l md:border-line md:bg-white/[0.02] md:px-8 md:py-6">
                  <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full bg-[image:var(--accent-gradient)] text-bg">
                    <CheckIcon width={12} height={12} strokeWidth={3} />
                  </span>
                  {row.agent}
                </p>
              </li>
            ))}
          </ul>
        </Reveal>
      </div>
    </section>
  );
}
