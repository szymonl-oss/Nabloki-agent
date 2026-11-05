import { useTranslations } from "next-intl";
import { Reveal } from "@/components/ui/Reveal";

const icons = [
  // A hand on a button: nothing goes out without a person's click.
  <svg key="click" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M9 11V5.5a1.5 1.5 0 0 1 3 0V11m0-1.5a1.5 1.5 0 0 1 3 0V11m0-.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5a6 6 0 0 1-4.6-2.2L5 15.5a1.6 1.6 0 0 1 2.4-2.1L9 15" />
  </svg>,
  // A lock: encrypted data, daily backups.
  <svg key="lock" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <rect x="5" y="10.5" width="14" height="10" rx="2" />
    <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
  </svg>,
  // A check in a badge: verified creator numbers.
  <svg key="check" viewBox="0 0 24 24" width={20} height={20} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
    <path d="M12 3l2.4 1.8 3 .1.9 2.9 2.4 1.8-.9 2.9.9 2.9-2.4 1.8-.9 2.9-3 .1L12 21l-2.4-1.8-3-.1-.9-2.9L3.3 14.4l.9-2.9-.9-2.9 2.4-1.8.9-2.9 3-.1z" />
    <path d="M8.5 12l2.4 2.4 4.6-4.8" />
  </svg>,
];

/** Three plain promises right under the hero, instead of testimonials we don't have yet. */
export function TrustStrip() {
  const t = useTranslations("trust");
  const items = t.raw("items") as { title: string; text: string }[];
  return (
    <section aria-label={t("label")} className="px-4 pb-6">
      <Reveal className="mx-auto grid max-w-5xl gap-3 sm:grid-cols-3">
        {items.map((item, i) => (
          <div key={item.title} className="flex items-start gap-3 rounded-2xl border border-line bg-white/[0.02] p-4">
            <span aria-hidden className="grid size-9 shrink-0 place-items-center rounded-lg bg-violet/10 text-violet">
              {icons[i]}
            </span>
            <div>
              <p className="font-medium">{item.title}</p>
              <p className="mt-0.5 text-sm text-muted">{item.text}</p>
            </div>
          </div>
        ))}
      </Reveal>
    </section>
  );
}
