import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter_Tight } from "next/font/google";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations, setRequestLocale, getMessages } from "next-intl/server";
import { routing } from "@/i18n/routing";
import { siteUrl } from "@/lib/site";
import "../globals.css";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin", "latin-ext"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin", "latin-ext"] });
const interTight = Inter_Tight({
  variable: "--font-inter-tight",
  subsets: ["latin", "latin-ext"],
  weight: ["500", "600"],
});

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }: LayoutProps<"/[locale]">): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: "meta" });

  return {
    metadataBase: new URL(siteUrl),
    title: t("title"),
    description: t("description"),
    alternates: {
      canonical: `/${locale}`,
      languages: Object.fromEntries(routing.locales.map((l) => [l, `/${l}`])),
    },
    openGraph: {
      title: t("title"),
      description: t("description"),
      siteName: "Nabloki",
      locale: ({ pl: "pl_PL", de: "de_DE", es: "es_ES", fr: "fr_FR", it: "it_IT", pt: "pt_PT", nl: "nl_NL" } as Record<string, string>)[locale] ?? "en_US",
      type: "website",
    },
    twitter: { card: "summary_large_image" },
    // Added to the phone's home screen it opens like an app (iPhone needs this for notifications).
    appleWebApp: { capable: true, title: "Nabloki", statusBarStyle: "black-translucent" },
    icons: { apple: "/icon-192.png" },
  };
}

export default async function LocaleLayout({ children, params }: LayoutProps<"/[locale]">) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  // Plan names and limits are for signed-in companies only (app/[locale]/app/layout.tsx):
  // public pages don't send them to the browser. Prices are discussed on a sales call.
  const publicMessages = Object.fromEntries(Object.entries(await getMessages()).filter(([ns]) => ns !== "pricing"));

  return (
    <html
      lang={locale}
      className={`${geistSans.variable} ${geistMono.variable} ${interTight.variable} antialiased`}
    >
      <body className="grain min-h-dvh">
        <NextIntlClientProvider messages={publicMessages}>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
