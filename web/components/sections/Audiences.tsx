import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";

/** Who it's for: a brand running its own campaigns, or an agency running many clients. */
export function Audiences({ openSignup = false }: { openSignup?: boolean }) {
  const t = useTranslations("audiences");
  const kinds = ["brand", "agency"] as const;
  return (
    <section id="for-whom" className="px-4 py-24 sm:py-28">
      <div className="mx-auto max-w-6xl">
        <SectionHeading eyebrow={t("eyebrow")} title={t("title")} />
        <div className="mt-12 grid gap-4 md:grid-cols-2">
          {kinds.map((k, i) => (
            <Reveal key={k} delay={0.06 * i} className="h-full">
              <article className="card flex h-full flex-col gap-5 p-7">
                <div>
                  <p className="eyebrow">{t(`${k}.eyebrow`)}</p>
                  <h3 className="mt-3 text-2xl font-semibold tracking-[-0.01em]">{t(`${k}.title`)}</h3>
                  <p className="mt-2 text-muted">{t(`${k}.text`)}</p>
                </div>
                <ul className="flex flex-col gap-3 text-[15px]">
                  {(t.raw(`${k}.points`) as string[]).map((point) => (
                    <li key={point} className="flex items-start gap-3">
                      <CheckIcon className="mt-0.5 shrink-0 text-violet" />
                      {point}
                    </li>
                  ))}
                </ul>
                {openSignup ? (
                  <Link href={`/register?kind=${k}`} className={buttonClass(k === "brand" ? "primary" : "secondary", "mt-auto self-start")}>
                    {t(`${k}.cta`)}
                  </Link>
                ) : null}
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
