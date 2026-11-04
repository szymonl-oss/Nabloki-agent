import { getTranslations } from "next-intl/server";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";

type Section = { h: string; p: string[] };

/** Privacy policy and terms: plain, readable sections from the messages file. */
export async function LegalPage({ doc }: { doc: "privacy" | "terms" }) {
  const t = await getTranslations(`legal.${doc}`);
  const sections = t.raw("sections") as Section[];
  return (
    <div className="px-4 py-10 sm:px-8">
      <div className="mx-auto max-w-3xl">
        <Link href="/" aria-label="Nabloki">
          <Logo />
        </Link>
        <h1 className="display mt-12 text-[clamp(36px,6vw,64px)]">{t("title")}</h1>
        <p className="mt-3 text-sm text-subtle">{t("updated")}</p>
        <p className="mt-6 rounded-2xl border border-coral/30 bg-coral/10 px-4 py-3 text-sm text-coral">{t("draft")}</p>
        <div className="mt-10 flex flex-col gap-8">
          {sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-xl font-semibold tracking-[-0.01em]">{s.h}</h2>
              {s.p.map((para) => (
                <p key={para} className="mt-3 text-pretty leading-relaxed text-muted">
                  {para}
                </p>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
