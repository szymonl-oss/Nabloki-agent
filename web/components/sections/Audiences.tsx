import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { Reveal } from "@/components/ui/Reveal";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { TalkButton } from "./TalkButton";

const ShopIcon = () => (
  <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 9h16l-1.5-4.5h-13zM5 9v10h14V9M9.5 19v-5h5v5" />
  </svg>
);
const TeamIcon = () => (
  <svg viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <circle cx="9" cy="8" r="3" />
    <circle cx="17" cy="9.5" r="2.4" />
    <path d="M3.5 19a5.5 5.5 0 0 1 11 0M14.5 19a4 4 0 0 1 6.5-3.1" />
  </svg>
);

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
                  <span aria-hidden className="mb-5 grid size-11 place-items-center rounded-xl border border-violet/30 bg-violet/10 text-violet">
                    {k === "brand" ? <ShopIcon /> : <TeamIcon />}
                  </span>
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
                ) : (
                  <TalkButton kind={k} className={buttonClass(k === "brand" ? "primary" : "secondary", "mt-auto self-start")}>
                    {t(`${k}.talk`)}
                  </TalkButton>
                )}
              </article>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}
