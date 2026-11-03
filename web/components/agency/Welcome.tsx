"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { useState, type CSSProperties, type FormEvent } from "react";
import { useRouter } from "@/i18n/navigation";
import type { Client } from "@/lib/workspace";
import { buttonClass } from "@/components/ui/Button";
import { CheckIcon } from "@/components/ui/icons";
import { useAgency } from "./AgencyContext";
import { fieldClass, NewClientForm } from "./NewClientForm";
import { PromptBox } from "./PromptBox";

const SWATCHES = ["#8b5cf6", "#0ea5e9", "#10b981", "#f59e0b", "#ef4444", "#ec4899", "#f5f5f4"];
const STEPS = ["agency", "client", "campaign"] as const;

async function markOnboarded() {
  await fetch("/api/workspaces/current", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ onboarded: true }),
  }).catch(() => {});
}

/** How the client will see the agency: a miniature of the approval page. */
function ClientPreview({ name, color, logo, client }: { name: string; color: string; logo: string; client: string | null }) {
  const t = useTranslations("agency.welcome");
  return (
    <div style={{ "--violet": color } as CSSProperties} className="card overflow-hidden">
      <div className="h-24 bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--violet)_45%,transparent),transparent_70%)]" />
      <div className="-mt-12 flex flex-col gap-4 p-5">
        <div className="flex items-center justify-between gap-3">
          {/^https:\/\/\S+$/.test(logo) ? (
            // eslint-disable-next-line @next/next/no-img-element -- the agency's own logo, any host
            <img src={logo} alt="" className="h-7 max-w-[140px] object-contain" referrerPolicy="no-referrer" />
          ) : (
            <span className="font-semibold tracking-tight">{name || t("agencyPlaceholder")}</span>
          )}
          <span className="text-xs text-muted">{t("previewFor", { client: client ?? "Lumi Skin" })}</span>
        </div>
        <p className="display text-3xl">{client ?? "Lumi Skin"}</p>
        <div className="rounded-2xl border border-line bg-bg/50 p-4">
          <p className="text-sm font-medium">{t("previewCampaign")}</p>
          <div className="mt-3 flex gap-2">
            <span className="rounded-full border border-success/60 bg-success/15 px-3 py-1 text-xs text-success">👍 {t("yes")}</span>
            <span className="rounded-full border border-line-strong px-3 py-1 text-xs text-muted">👎 {t("no")}</span>
            <span className="ml-auto rounded-full bg-violet px-3 py-1 text-xs font-medium text-white">{t("save")}</span>
          </div>
        </div>
        <p className="text-xs text-subtle">{t("previewNote")}</p>
      </div>
    </div>
  );
}

const BRAND_STEPS = ["brand", "campaign", "launch"] as const;

/**
 * A brand's first minutes: confirm the brand (its site was given at sign-up), describe
 * the first campaign, then start the Negotiator with ready settings inside the campaign.
 */
function BrandWelcome() {
  const t = useTranslations("agency.welcome.brand");
  const tw = useTranslations("agency.welcome");
  const router = useRouter();
  const reduce = useReducedMotion();
  const { workspace, clients, reload } = useAgency();
  const own = clients?.[0] ?? null;
  const [step, setStep] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const brandName = name ?? own?.name ?? workspace?.name ?? "";
  const brandUrl = url ?? own?.url ?? "";
  const brandColor = color ?? workspace?.brandColor ?? SWATCHES[0];

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!own) return;
    setError(false);
    const [a, b] = await Promise.all([
      fetch("/api/workspaces/current", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: brandName.trim() || workspace?.name, brandColor, timeBudgetMin: minutes ?? workspace?.timeBudgetMin ?? 20 }) }),
      fetch(`/api/clients/${own.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: brandName.trim() || own.name, url: brandUrl.trim() || own.url }) }),
    ]);
    if (!a.ok || !b.ok) return setError(true);
    await reload();
    setStep(1);
  }

  async function skip() {
    await markOnboarded();
    await reload();
    router.push(own ? `/app/c/${own.id}` : "/app");
  }

  const slide = reduce ? {} : { initial: { opacity: 0, x: 16 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -16 }, transition: { duration: 0.22 } };

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{tw("eyebrow")}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-3 text-pretty text-muted">{t("subtitle")}</p>
      </header>

      <ol className="flex gap-2" aria-label={tw("progress")}>
        {BRAND_STEPS.map((s, i) => (
          <li key={s} className="flex flex-1 flex-col gap-2" aria-current={i === step ? "step" : undefined}>
            <span className={`h-1 rounded-full transition-colors duration-500 ${i <= step ? "bg-violet" : "bg-white/10"}`} />
            <span className={`flex items-center gap-1.5 text-xs ${i === step ? "text-fg" : "text-subtle"}`}>
              {i < step ? <CheckIcon width={12} height={12} className="text-success" /> : <span className="font-mono">{i + 1}</span>}
              {t(`steps.${s}`)}
            </span>
          </li>
        ))}
      </ol>

      <AnimatePresence mode="wait">
        {step === 0 ? (
          <motion.form key="brand" {...slide} onSubmit={save} className="card flex flex-col gap-5 p-5 sm:p-6">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("name")}</span>
              <input className={`${fieldClass} h-11`} value={brandName} onChange={(e) => setName(e.target.value)} autoFocus />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("url")}</span>
              <input className={`${fieldClass} h-11`} value={brandUrl} onChange={(e) => setUrl(e.target.value)} inputMode="url" />
              <span className="text-xs text-subtle">{t("urlHint")}</span>
            </label>
            <fieldset className="flex flex-col gap-2">
              <legend className="mb-1.5 text-sm text-muted">{t("color")}</legend>
              <div className="flex flex-wrap items-center gap-2">
                {SWATCHES.map((c) => (
                  <button key={c} type="button" aria-label={c} aria-pressed={brandColor === c} onClick={() => setColor(c)} className={`size-9 rounded-full border-2 transition-transform ${brandColor === c ? "scale-110 border-fg" : "border-transparent"}`} style={{ background: c }} />
                ))}
              </div>
            </fieldset>
            {/* One question sets the pace: the agent starts only as many conversations as fit this time. */}
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("minutesQuestion")}</span>
              <select
                value={minutes ?? workspace?.timeBudgetMin ?? 20}
                onChange={(e) => setMinutes(Number(e.target.value))}
                className="h-11 w-48 rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg"
              >
                {[10, 15, 20, 30, 45, 60, 90, 120].map((n) => (
                  <option key={n} value={n}>
                    {t("minutesOption", { n })}
                  </option>
                ))}
              </select>
              <span className="text-xs text-subtle">{t("minutesHint")}</span>
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" disabled={!own} className={buttonClass("primary", "disabled:opacity-60")}>
                {tw("next")}
              </button>
              {error ? <p className="text-sm text-coral">{tw("error")}</p> : null}
            </div>
          </motion.form>
        ) : (
          <motion.div key="campaign" {...slide} className="card flex flex-col gap-4 p-5 sm:p-6">
            {own ? <PromptBox clientId={own.id} clientName={own.name} onStarted={markOnboarded} /> : null}
            <p className="text-sm text-subtle">{t("launchHint")}</p>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-4 text-sm">
        {step > 0 ? (
          <button type="button" onClick={() => setStep(step - 1)} className="text-muted hover:text-fg">
            ← {tw("back")}
          </button>
        ) : null}
        <button type="button" onClick={skip} className="text-subtle underline-offset-4 hover:text-fg hover:underline">
          {tw("skip")}
        </button>
      </div>
    </div>
  );
}

export function Welcome() {
  const { workspace } = useAgency();
  return workspace?.kind === "brand" ? <BrandWelcome /> : <AgencyWelcome />;
}

function AgencyWelcome() {
  const t = useTranslations("agency.welcome");
  const router = useRouter();
  const reduce = useReducedMotion();
  const { workspace, reload } = useAgency();
  const [step, setStep] = useState(0);
  const [name, setName] = useState<string | null>(null);
  const [color, setColor] = useState<string | null>(null);
  const [logo, setLogo] = useState("");
  const [client, setClient] = useState<Client | null>(null);
  const [error, setError] = useState(false);
  const agencyName = name ?? workspace?.name ?? "";
  const agencyColor = color ?? workspace?.brandColor ?? SWATCHES[0];

  async function saveAgency(e: FormEvent) {
    e.preventDefault();
    setError(false);
    const res = await fetch("/api/workspaces/current", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: agencyName.trim() || workspace?.name, brandColor: agencyColor, logoUrl: logo.trim() || null }),
    });
    if (!res.ok) return setError(true);
    await reload();
    setStep(1);
  }

  async function skip() {
    await markOnboarded();
    await reload();
    router.push("/app");
  }

  const slide = reduce ? {} : { initial: { opacity: 0, x: 16 }, animate: { opacity: 1, x: 0 }, exit: { opacity: 0, x: -16 }, transition: { duration: 0.22 } };

  return (
    <div className="mx-auto grid max-w-5xl gap-10 px-4 pt-10 pb-20 sm:px-8 lg:grid-cols-[1.1fr_0.9fr]">
      <div className="flex flex-col gap-8">
        <header>
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
          <p className="mt-3 text-pretty text-muted">{t("subtitle")}</p>
        </header>

        <ol className="flex gap-2" aria-label={t("progress")}>
          {STEPS.map((s, i) => (
            <li key={s} className="flex flex-1 flex-col gap-2" aria-current={i === step ? "step" : undefined}>
              <span className={`h-1 rounded-full transition-colors duration-500 ${i <= step ? "bg-violet" : "bg-white/10"}`} />
              <span className={`flex items-center gap-1.5 text-xs ${i === step ? "text-fg" : "text-subtle"}`}>
                {i < step ? <CheckIcon width={12} height={12} className="text-success" /> : <span className="font-mono">{i + 1}</span>}
                {t(`steps.${s}`)}
              </span>
            </li>
          ))}
        </ol>

        <AnimatePresence mode="wait">
          {step === 0 ? (
            <motion.form key="agency" {...slide} onSubmit={saveAgency} className="card flex flex-col gap-5 p-5 sm:p-6">
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted">{t("agencyName")}</span>
                <input className={`${fieldClass} h-11`} value={agencyName} onChange={(e) => setName(e.target.value)} placeholder={t("agencyPlaceholder")} autoFocus />
              </label>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-sm text-muted">{t("color")}</legend>
                <div className="flex flex-wrap items-center gap-2">
                  {SWATCHES.map((c) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={c}
                      aria-pressed={agencyColor === c}
                      onClick={() => setColor(c)}
                      className={`size-9 rounded-full border-2 transition-transform ${agencyColor === c ? "scale-110 border-fg" : "border-transparent"}`}
                      style={{ background: c }}
                    />
                  ))}
                  <input type="color" aria-label={t("customColor")} value={agencyColor} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-lg border border-line-strong bg-bg/70 p-1" />
                </div>
              </fieldset>
              <label className="flex flex-col gap-1.5">
                <span className="text-sm text-muted">{t("logo")}</span>
                <input className={`${fieldClass} h-11`} value={logo} onChange={(e) => setLogo(e.target.value)} placeholder="https://…/logo.png" inputMode="url" />
                <span className="text-xs text-subtle">{t("logoHint")}</span>
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <button type="submit" className={buttonClass("primary")}>
                  {t("next")}
                </button>
                {error ? <p className="text-sm text-coral">{t("error")}</p> : null}
              </div>
            </motion.form>
          ) : step === 1 ? (
            <motion.div key="client" {...slide}>
              <NewClientForm
                onCreated={(c) => {
                  setClient(c);
                  setStep(2);
                }}
              />
            </motion.div>
          ) : (
            <motion.div key="campaign" {...slide} className="card p-5 sm:p-6">
              {client ? <PromptBox clientId={client.id} clientName={client.name} onStarted={markOnboarded} /> : null}
            </motion.div>
          )}
        </AnimatePresence>

        <div className="flex flex-wrap items-center gap-4 text-sm">
          {step > 0 && step < 2 ? (
            <button type="button" onClick={() => setStep(step - 1)} className="text-muted hover:text-fg">
              ← {t("back")}
            </button>
          ) : null}
          <button type="button" onClick={skip} className="text-subtle underline-offset-4 hover:text-fg hover:underline">
            {t("skip")}
          </button>
        </div>
      </div>

      <aside className="flex flex-col gap-3 lg:pt-28">
        <p className="eyebrow">{t("previewTitle")}</p>
        <ClientPreview name={agencyName} color={agencyColor} logo={logo} client={client?.name ?? null} />
      </aside>
    </div>
  );
}
