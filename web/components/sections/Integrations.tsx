import { useTranslations } from "next-intl";
import type { SVGProps } from "react";
import { ChatMark, GmailMark, GoogleMark, InstagramMark, ShopifyMark, TiktokMark, YoutubeMark } from "@/components/ui/brandIcons";

// Integrations, not customers: a small monochrome mark next to each name.
const items: { name: string; Mark: (p: SVGProps<SVGSVGElement>) => React.ReactElement }[] = [
  { name: "Shopify", Mark: ShopifyMark },
  { name: "Gmail", Mark: GmailMark },
  { name: "Slack", Mark: ChatMark },
  { name: "Instagram", Mark: InstagramMark },
  { name: "TikTok", Mark: TiktokMark },
  { name: "Google Workspace", Mark: GoogleMark },
  { name: "YouTube", Mark: YoutubeMark },
];

export function Integrations() {
  const t = useTranslations("integrations");

  return (
    <section aria-label={t("label")} className="px-4 py-10">
      <p className="eyebrow text-center">{t("label")}</p>
      <div className="relative mx-auto mt-6 max-w-5xl overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_15%,black_85%,transparent)]">
        <ul className="animate-marquee flex w-max gap-12 py-2">
          {[...items, ...items].map(({ name, Mark }, i) => (
            <li key={i} aria-hidden={i >= items.length} className="flex items-center gap-2.5 whitespace-nowrap text-lg font-medium text-white/45 transition-colors hover:text-white/80">
              <Mark />
              {name}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
