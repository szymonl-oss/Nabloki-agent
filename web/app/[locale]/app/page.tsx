import type { Metadata } from "next";
import { getTranslations, setRequestLocale } from "next-intl/server";
import { Suspense } from "react";
import { RunsList } from "@/components/app/RunsList";
import { StartForm } from "@/components/app/StartForm";

export async function generateMetadata({ params }: PageProps<"/[locale]/app">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "app" });
  return { title: `${t("title")} · Nabloki`, robots: { index: false } };
}

export default async function StartPage({ params }: PageProps<"/[locale]/app">) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations("app.start");
  const steps = t.raw("steps") as string[];

  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center pt-10 text-center sm:pt-20">
      <span className="eyebrow">{t("eyebrow")}</span>
      <h1 className="display mt-5 text-balance text-[clamp(40px,6.5vw,80px)]">{t("title")}</h1>
      <p className="mt-6 max-w-2xl text-pretty text-lg text-muted">{t("subtitle")}</p>
      <div className="mt-10 w-full text-left">
        <Suspense>
          <StartForm />
        </Suspense>
      </div>
      <ol className="mt-6 flex flex-wrap justify-center gap-2 text-sm text-muted">
        {steps.map((s, i) => (
          <li key={s} className="flex items-center gap-2 rounded-full border border-line px-3 py-1.5">
            <span className="font-mono text-subtle">{i + 1}</span>
            {s}
          </li>
        ))}
      </ol>
      <p className="mt-6 text-sm text-subtle">{t("note")}</p>
      <RunsList />
    </div>
  );
}
