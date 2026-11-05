import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";
import { LangSwitch } from "./Nav";

/** Brand, product links (ending with the call), company links and the language. */
export function Footer() {
  const t = useTranslations("footer");
  const nav = useTranslations("nav");

  return (
    <footer className="border-t border-line px-4 py-14">
      <div className="mx-auto grid max-w-6xl gap-10 sm:grid-cols-[1.4fr_1fr_1fr]">
        <div className="flex flex-col gap-4">
          <Logo />
          <p className="max-w-xs text-sm text-muted">{t("tagline")}</p>
          <div>
            <LangSwitch />
          </div>
        </div>
        <nav aria-label={t("product")} className="flex flex-col gap-2.5 text-sm">
          <p className="eyebrow mb-1">{t("product")}</p>
          <a href="#how" className="text-muted hover:text-fg">{nav("how")}</a>
          <a href="#features" className="text-muted hover:text-fg">{nav("features")}</a>
          <a href="#faq" className="text-muted hover:text-fg">{nav("faq")}</a>
          <a href="#demo" className="text-fg hover:text-violet">{nav("cta")}</a>
        </nav>
        <nav aria-label={t("company")} className="flex flex-col gap-2.5 text-sm">
          <p className="eyebrow mb-1">{t("company")}</p>
          {/* TODO: contact address before launch */}
          <a href="mailto:hello@nabloki.com" className="text-muted hover:text-fg">{t("contact")}</a>
          <Link href="/privacy" className="text-muted hover:text-fg">{t("privacy")}</Link>
          <Link href="/terms" className="text-muted hover:text-fg">{t("terms")}</Link>
        </nav>
      </div>
      <p className="mx-auto mt-12 max-w-6xl border-t border-line pt-6 text-xs text-subtle">© 2026 Nabloki. {t("rights")}</p>
    </footer>
  );
}
