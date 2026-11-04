import { useTranslations } from "next-intl";

// Shown as plain wordmarks: these are integrations, not customers.
const names = ["Shopify", "Gmail", "Slack", "Instagram", "TikTok", "Google Workspace", "YouTube"];

export function Integrations() {
  const t = useTranslations("integrations");

  return (
    <section aria-label={t("label")} className="px-4 py-10">
      <p className="eyebrow text-center">{t("label")}</p>
      <div className="relative mx-auto mt-6 max-w-5xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_15%,black_85%,transparent)]">
        <ul className="animate-marquee flex w-max gap-14 py-2">
          {[...names, ...names].map((name, i) => (
            <li
              key={i}
              aria-hidden={i >= names.length}
              className="whitespace-nowrap text-xl font-medium tracking-[-0.01em] text-white/40"
            >
              {name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
