import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { Logo } from "@/components/ui/Logo";

export function Footer() {
  const t = useTranslations("footer");

  return (
    <footer className="border-t border-line px-4 py-12">
      <div className="mx-auto flex max-w-6xl flex-col gap-8 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Logo />
          <p className="mt-3 max-w-xs text-sm text-muted">{t("tagline")}</p>
        </div>
        <div className="flex flex-col gap-3 text-sm text-subtle sm:items-end">
          <div className="flex gap-6">
            {/* TODO: contact address before launch */}
            <Link href="/privacy" className="hover:text-fg">{t("privacy")}</Link>
            <Link href="/terms" className="hover:text-fg">{t("terms")}</Link>
            <a href="mailto:hello@nabloki.com" className="hover:text-fg">{t("contact")}</a>
          </div>
          <p>© 2026 Nabloki. {t("rights")}</p>
        </div>
      </div>
    </footer>
  );
}
