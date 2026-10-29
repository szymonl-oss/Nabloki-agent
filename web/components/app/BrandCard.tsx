"use client";

import { useTranslations } from "next-intl";
import { useState, type FormEvent } from "react";
import type { BrandProfile } from "@/lib/agent/schemas";
import { buttonClass } from "@/components/ui/Button";
import { PlatformIcon } from "./PlatformIcon";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="eyebrow text-[10px]">{label}</dt>
      <dd className="mt-1.5 text-[15px] text-fg">{children}</dd>
    </div>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((item) => (
        <span key={item} className="rounded-full border border-line bg-white/[0.04] px-2.5 py-1 text-sm">
          {item}
        </span>
      ))}
    </div>
  );
}

export function BrandCard({
  brand,
  url,
  canCorrect,
  onCorrect,
}: {
  brand: BrandProfile;
  url: string;
  canCorrect: boolean;
  onCorrect: (text: string) => Promise<void>;
}) {
  const t = useTranslations("app.brand");
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (text.trim().length < 3) return;
    setBusy(true);
    await onCorrect(text.trim());
    setBusy(false);
    setOpen(false);
    setText("");
  }

  return (
    <section aria-labelledby="brand-title" className="card p-6 sm:p-8">
      <p className="eyebrow">{t("eyebrow")}</p>
      <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <h2 id="brand-title" className="display text-[clamp(32px,4vw,48px)]">
          {brand.name}
        </h2>
        <a href={url} target="_blank" rel="noreferrer" className="truncate text-sm text-muted hover:text-fg">
          {url.replace(/^https?:\/\//, "")}
        </a>
      </div>
      <p className="mt-3 max-w-3xl text-pretty text-lg text-muted">{brand.summary}</p>

      <dl className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <Field label={t("audience")}>
          {brand.audience.description}
          <span className="mt-1 block text-sm text-muted">
            {brand.audience.ageRange} · {t(`genders.${brand.audience.gender}`)}
          </span>
        </Field>
        <Field label={t("segment")}>
          {t(`segments.${brand.priceSegment}`)} · {brand.category}
        </Field>
        <Field label={t("market")}>
          {brand.market.country} · {brand.market.language.toUpperCase()}
          {brand.socials.length ? (
            <span className="mt-1.5 flex gap-2 text-muted">
              {brand.socials.map((s) => (
                <a key={s.url} href={s.url} target="_blank" rel="noreferrer" aria-label={s.platform} className="hover:text-fg">
                  <PlatformIcon platform={s.platform} />
                </a>
              ))}
            </span>
          ) : null}
        </Field>
        <Field label={t("tone")}>{brand.tone}</Field>
        <Field label={t("aesthetics")}>{brand.aesthetics}</Field>
        <Field label={t("products")}>
          <Chips items={brand.products.slice(0, 6)} />
        </Field>
        <Field label={t("usp")}>
          <Chips items={brand.usp} />
        </Field>
        <Field label={t("competitors")}>
          <Chips items={brand.competitors.map((c) => c.name)} />
        </Field>
        {brand.avoid.length ? (
          <Field label={t("avoid")}>
            <Chips items={brand.avoid} />
          </Field>
        ) : null}
      </dl>

      <div className="mt-8 border-t border-line pt-5">
        {open ? (
          <form onSubmit={submit} className="flex flex-col gap-3 sm:flex-row">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoFocus
              maxLength={1000}
              placeholder={t("correctPlaceholder")}
              aria-label={t("correct")}
              className="h-11 min-w-0 flex-1 rounded-full border border-line-strong bg-bg/60 px-4 text-[15px] text-fg placeholder:text-subtle outline-none focus:border-violet"
            />
            <button type="submit" disabled={busy || !canCorrect} className={buttonClass("primary", "h-11 disabled:opacity-60")}>
              {t("correctSubmit")}
            </button>
          </form>
        ) : (
          <button
            type="button"
            disabled={!canCorrect}
            onClick={() => setOpen(true)}
            className="text-sm text-muted underline decoration-white/20 underline-offset-4 hover:text-fg disabled:opacity-50"
          >
            {t("correct")}
          </button>
        )}
      </div>
    </section>
  );
}
