import { useTranslations } from "next-intl";
import { PlusIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";

type Item = { q: string; a: string };

export function Faq() {
  const t = useTranslations("faq");
  const items = t.raw("items") as Item[];

  return (
    <section id="faq" className="px-4 py-24 sm:py-32">
      <div className="mx-auto grid max-w-6xl gap-12 lg:grid-cols-[1fr_1.6fr]">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} align="left" />
        <Reveal delay={0.1}>
          <div className="flex flex-col gap-3">
            {items.map((item) => (
              <details key={item.q} className="group card px-6 open:bg-white/[0.04]">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-6 py-5 text-left text-[17px] font-medium [&::-webkit-details-marker]:hidden">
                  {item.q}
                  <PlusIcon className="shrink-0 text-muted transition-transform duration-300 group-open:rotate-45" />
                </summary>
                <p className="pb-6 text-pretty text-muted">{item.a}</p>
              </details>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}
