"use client";

import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type CSSProperties, type ReactNode } from "react";
import type { PortalView } from "@/lib/portal";

const REFRESH_MS = 20000;
const MAX_FILE = 4 * 1024 * 1024;

const field =
  "w-full rounded-xl border border-line-strong bg-bg/70 px-3 text-[15px] text-fg placeholder:text-subtle outline-none transition focus:border-violet focus:ring-4 focus:ring-violet/20";
const primary = "inline-flex h-11 items-center justify-center rounded-full bg-violet px-5 text-sm font-medium text-white transition-opacity disabled:opacity-50";

type StepState = "done" | "you" | "us" | "later";
type Send = (body: Record<string, unknown>) => Promise<string | null>;

function Step({ n, title, state, children }: { n: number; title: string; state: StepState; children?: ReactNode }) {
  const t = useTranslations("portal.state");
  const badge = {
    done: "border-success/40 bg-success/10 text-success",
    you: "border-violet/60 bg-violet/15 text-fg",
    us: "border-line-strong text-muted",
    later: "border-line text-subtle",
  }[state];
  return (
    <li className={`card flex flex-col gap-3 p-5 sm:p-6 ${state === "you" ? "!border-violet/50" : ""} ${state === "later" ? "opacity-60" : ""}`}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="flex items-center gap-3 text-lg font-semibold tracking-[-0.01em]">
          <span aria-hidden className={`grid size-7 shrink-0 place-items-center rounded-full border text-xs ${badge}`}>
            {state === "done" ? "✓" : n}
          </span>
          {title}
        </h2>
        <span className={`shrink-0 rounded-full border px-2.5 py-0.5 text-xs ${badge}`}>{t(state)}</span>
      </div>
      {children}
    </li>
  );
}

function Linkified({ text, className = "" }: { text: string; className?: string }) {
  return (
    <p className={`whitespace-pre-line break-words ${className}`}>
      {text.split(/(https?:\/\/\S+)/g).map((part, i) =>
        /^https?:\/\//.test(part) ? (
          <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="text-violet underline underline-offset-4">
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

function useSubmit(send: Send) {
  const t = useTranslations("portal");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    const err = await send(body);
    setBusy(false);
    if (err) setError(t.has(`errors.${err}`) ? t(`errors.${err}`) : t("errors.generic"));
    return !err;
  };
  const status = error ? (
    <p role="alert" className="text-sm text-coral">
      {error}
    </p>
  ) : null;
  return { busy, submit, status };
}

function DetailsForm({ view, send }: { view: PortalView; send: Send }) {
  const t = useTranslations("portal.details");
  const [address, setAddress] = useState(view.address ?? "");
  const [date, setDate] = useState(view.postingDate?.slice(0, 10) ?? "");
  const { busy, submit, status } = useSubmit(send);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        submit({ type: "details", address, postingDate: date || null });
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        {t("address")}
        <textarea required minLength={5} maxLength={500} rows={3} value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t("addressPlaceholder")} className={`${field} py-2`} />
      </label>
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        {t("date")}
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${field} h-11 sm:max-w-60`} />
      </label>
      {status}
      <button type="submit" disabled={busy || address.trim().length < 5} className={`${primary} self-start`}>
        {view.address ? t("update") : t("save")}
      </button>
    </form>
  );
}

/** A visit: the creator picks one of the offered times. */
function BookingForm({ view, send }: { view: PortalView; send: Send }) {
  const t = useTranslations("portal.visit");
  const locale = useLocale();
  const [slot, setSlot] = useState(view.booking ?? "");
  const { busy, submit, status } = useSubmit(send);
  const label = (x: string) => new Date(x).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  if (!view.slots.length) return <p className="text-sm text-muted">{t("none")}</p>;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (slot) submit({ type: "book", slot });
      }}
    >
      <div role="radiogroup" aria-label={t("pick")} className="flex flex-col gap-2">
        {view.slots.map((x) => (
          <label key={x} className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 text-sm ${slot === x ? "border-violet bg-violet/10" : "border-line"}`}>
            <input type="radio" name="slot" value={x} checked={slot === x} onChange={() => setSlot(x)} className="accent-[var(--violet)]" />
            <span className="first-letter:uppercase">{label(x)}</span>
          </label>
        ))}
      </div>
      {status}
      <button type="submit" disabled={busy || !slot} className={`${primary} self-start`}>
        {view.booking ? t("change") : t("save")}
      </button>
    </form>
  );
}

function ContractBox({ text, send }: { text: string; send: Send }) {
  const t = useTranslations("portal.contract");
  const [agree, setAgree] = useState(false);
  const { busy, submit, status } = useSubmit(send);
  return (
    <div className="flex flex-col gap-3">
      <pre tabIndex={0} aria-label={t("text")} className="max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-bg/60 p-4 font-sans text-sm leading-relaxed">
        {text}
      </pre>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-4 accent-[var(--violet)]" />
        {t("agree")}
      </label>
      {status}
      <button type="button" disabled={!agree || busy} onClick={() => submit({ type: "accept_contract", confirm: true })} className={`${primary} self-start`}>
        {t("accept")}
      </button>
    </div>
  );
}

function TextForm({ type, label, placeholder, button, rows = 5, send }: { type: "draft" | "message"; label: string; placeholder: string; button: string; rows?: number; send: Send }) {
  const [text, setText] = useState("");
  const { busy, submit, status } = useSubmit(send);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await submit({ type, text })) setText("");
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        {label}
        <textarea required rows={rows} maxLength={type === "draft" ? 5000 : 3000} value={text} onChange={(e) => setText(e.target.value)} placeholder={placeholder} className={`${field} py-2`} />
      </label>
      {status}
      <button type="submit" disabled={busy || !text.trim()} className={`${primary} self-start`}>
        {button}
      </button>
    </form>
  );
}

function PublishForm({ send }: { send: Send }) {
  const t = useTranslations("portal.publish");
  const [url, setUrl] = useState("");
  const { busy, submit, status } = useSubmit(send);
  return (
    <form
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
      onSubmit={(e) => {
        e.preventDefault();
        submit({ type: "published", url: url.trim() });
      }}
    >
      <label className="flex min-w-0 flex-1 flex-col gap-1.5 text-sm text-muted">
        {t("url")}
        <input type="url" required value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" className={`${field} h-11`} />
      </label>
      <button type="submit" disabled={busy || !/^https?:\/\/\S+\.\S+/.test(url.trim())} className={primary}>
        {t("send")}
      </button>
      {status}
    </form>
  );
}

function StatsForm({ send }: { send: Send }) {
  const t = useTranslations("portal.stats");
  const [v, setV] = useState({ views: "", likes: "", comments: "" });
  const { busy, submit, status } = useSubmit(send);
  const num = (s: string) => (s.trim() === "" ? null : Math.max(0, Math.round(Number(s.replace(/\s/g, "")))));
  const valid = Object.values(v).some((s) => s.trim() !== "" && Number.isFinite(Number(s.replace(/\s/g, ""))));
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await submit({ type: "stats", views: num(v.views), likes: num(v.likes), comments: num(v.comments) })) setV({ views: "", likes: "", comments: "" });
      }}
    >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {(["views", "likes", "comments"] as const).map((k) => (
          <label key={k} className="flex flex-col gap-1.5 text-sm text-muted">
            {t(k)}
            <input inputMode="numeric" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} className={`${field} h-11`} />
          </label>
        ))}
      </div>
      {status}
      <button type="submit" disabled={busy || !valid} className={`${primary} self-start`}>
        {t("send")}
      </button>
    </form>
  );
}

/** Who the brand pays, and the papers it needs before paying (by both countries). */
function BillingStep({ billing, send }: { billing: NonNullable<PortalView["billing"]>; send: Send }) {
  const t = useTranslations("portal.billing");
  const p = billing.payee;
  const [form, setForm] = useState<"individual" | "company">(p?.form ?? "individual");
  const [legalName, setLegalName] = useState(p?.legalName ?? "");
  const [country, setCountry] = useState(p?.country ?? billing.defaultCountry);
  const [taxId, setTaxId] = useState(p?.taxId ?? "");
  const [vatId, setVatId] = useState(p?.vatId ?? "");
  const [editing, setEditing] = useState(!p);
  const { busy, submit, status } = useSubmit(send);
  const docs = useSubmit(send);
  const [values, setValues] = useState<Record<string, string>>({});

  async function upload(kind: string, file: File) {
    if (file.size > MAX_FILE) return;
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(file);
    });
    await docs.submit({ type: "payee_doc", kind, value: null, file: { name: file.name, type: file.type, data } });
  }

  return (
    <div className="flex flex-col gap-4">
      {editing ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={async (e) => {
            e.preventDefault();
            if (await submit({ type: "payee", form, legalName, country, taxId: taxId.trim() || null, vatId: vatId.trim() || null })) setEditing(false);
          }}
        >
          <div role="radiogroup" aria-label={t("form")} className="flex flex-wrap gap-2">
            {(["individual", "company"] as const).map((f) => (
              <label key={f} className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${form === f ? "border-violet bg-violet/10" : "border-line"}`}>
                <input type="radio" name="form" checked={form === f} onChange={() => setForm(f)} className="accent-[var(--violet)]" />
                {t(`forms.${f}`)}
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1.5 text-sm text-muted">
            {t(form === "company" ? "companyName" : "personName")}
            <input required minLength={2} maxLength={200} value={legalName} onChange={(e) => setLegalName(e.target.value)} className={`${field} h-11`} />
          </label>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="flex flex-col gap-1.5 text-sm text-muted">
              {t("country")}
              <input required maxLength={2} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} placeholder="PL, DE, US…" className={`${field} h-11 uppercase`} />
            </label>
            {form === "company" ? (
              <>
                <label className="flex flex-col gap-1.5 text-sm text-muted">
                  {t("taxId")}
                  <input maxLength={40} value={taxId} onChange={(e) => setTaxId(e.target.value)} className={`${field} h-11`} />
                </label>
                <label className="flex flex-col gap-1.5 text-sm text-muted">
                  {t("vatId")}
                  <input maxLength={20} value={vatId} onChange={(e) => setVatId(e.target.value)} placeholder="DE123456789" className={`${field} h-11`} />
                </label>
              </>
            ) : null}
          </div>
          {status}
          <button type="submit" disabled={busy || legalName.trim().length < 2 || country.length !== 2} className={`${primary} self-start`}>
            {t("save")}
          </button>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-bg/60 px-3 py-2 text-sm">
          <span>
            {p!.legalName} · {t(`forms.${p!.form}`)} · {p!.country}
            {p!.taxId ? ` · ${p!.taxId}` : ""}
          </span>
          <button type="button" onClick={() => setEditing(true)} className="text-violet underline underline-offset-4">
            {t("change")}
          </button>
        </div>
      )}
      {p && billing.docs.length ? (
        <ul className="flex flex-col gap-2">
          {billing.docs.map((d) => (
            <li key={d.kind} className="flex flex-col gap-2 rounded-xl border border-line px-3 py-2 text-sm">
              <p className="font-medium">
                {d.done ? "✓ " : ""}
                {d.label}
              </p>
              <p className="text-muted">{d.why}</p>
              {!d.done ? (
                d.file ? (
                  <input
                    type="file"
                    accept="application/pdf,image/png,image/jpeg"
                    aria-label={d.label}
                    onChange={(e) => e.target.files?.[0] && upload(d.kind, e.target.files[0])}
                    className="text-sm file:mr-3 file:h-9 file:rounded-full file:border file:border-line-strong file:bg-transparent file:px-4 file:text-fg"
                  />
                ) : (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      docs.submit({ type: "payee_doc", kind: d.kind, value: values[d.kind] ?? "", file: null });
                    }}
                  >
                    <input aria-label={d.label} value={values[d.kind] ?? ""} onChange={(e) => setValues((v) => ({ ...v, [d.kind]: e.target.value }))} maxLength={300} className={`${field} h-10 max-w-72`} />
                    <button type="submit" disabled={docs.busy || !(values[d.kind] ?? "").trim()} className={primary}>
                      {t("send")}
                    </button>
                  </form>
                )
              ) : null}
            </li>
          ))}
          {docs.status}
        </ul>
      ) : null}
    </div>
  );
}

function InvoiceForm({ send }: { send: Send }) {
  const t = useTranslations("portal.invoice");
  const [file, setFile] = useState<File | null>(null);
  const [note, setNote] = useState("");
  const [tooBig, setTooBig] = useState(false);
  const { busy, submit, status } = useSubmit(send);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    let payload: { name: string; type: string; data: string } | null = null;
    if (file) {
      const data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      payload = { name: file.name, type: file.type, data };
    }
    await submit({ type: "invoice", note: note.trim() || null, file: payload });
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={onSubmit}>
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        {t("file")}
        <input
          type="file"
          accept="application/pdf,image/png,image/jpeg"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null;
            setTooBig(Boolean(f && f.size > MAX_FILE));
            setFile(f && f.size <= MAX_FILE ? f : null);
          }}
          className="text-sm file:mr-3 file:h-10 file:rounded-full file:border file:border-line-strong file:bg-transparent file:px-4 file:text-fg"
        />
      </label>
      {tooBig ? <p className="text-sm text-coral">{t("tooBig")}</p> : null}
      <label className="flex flex-col gap-1.5 text-sm text-muted">
        {t("note")}
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={t("notePlaceholder")} className={`${field} h-11`} />
      </label>
      {status}
      <button type="submit" disabled={busy || (!file && !note.trim())} className={`${primary} self-start`}>
        {t("send")}
      </button>
    </form>
  );
}

export function PortalRoom({ token }: { token: string }) {
  const t = useTranslations("portal");
  const locale = useLocale();
  const [view, setView] = useState<PortalView | null>(null);
  const [missing, setMissing] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch(`/api/portal/${token}`, { cache: "no-store" }).catch(() => null);
    if (!res) return;
    if (res.status === 404) return setMissing(true);
    if (res.ok) setView((await res.json()) as PortalView);
  }, [token]);

  useEffect(() => {
    let alive = true;
    const tick = () => alive && load();
    tick();
    // Our answers (feedback, approval) arrive while the page is open.
    const id = setInterval(tick, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [load]);

  const send: Send = useCallback(
    async (body) => {
      const res = await fetch(`/api/portal/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      if (!res) return "generic";
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return (data as { error?: string }).error ?? "generic";
      setView(data as PortalView);
      return null;
    },
    [token],
  );

  if (missing) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="display text-4xl">{t("notFound")}</h1>
        <p className="text-muted">{t("notFoundHint")}</p>
      </main>
    );
  }
  if (!view) return <main className="mx-auto mt-24 h-40 max-w-3xl animate-pulse rounded-[var(--card-radius)] bg-white/[0.03]" />;

  const date = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric" }) : "—");
  const money = (n: number, currency: string) => new Intl.NumberFormat(locale, { style: "currency", currency, maximumFractionDigits: 0 }).format(n);
  const style = { "--violet": view.agency.brandColor } as CSSProperties;
  const first = view.creatorName.split(" ")[0];
  const d = view.draft;

  // The first step depends on what the creator gets: an address for a parcel, a time for a visit, nothing otherwise.
  const firstStep = view.reward === "product" ? "address" : view.reward === "visit" ? "visit" : null;
  const detailsDone = firstStep === "address" ? Boolean(view.address) : firstStep === "visit" ? Boolean(view.booking) : true;
  const detailsState: StepState = detailsDone ? "done" : "you";
  const contractState: StepState = view.contract.status === "accepted" ? "done" : view.contract.status === "sent" ? "you" : detailsDone ? "us" : "later";
  const slotLabel = (x: string) => new Date(x).toLocaleString(locale, { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const briefState: StepState = view.brief ? "done" : view.contract.status === "accepted" ? "us" : "later";
  const draftState: StepState = d.status === "approved" ? "done" : d.status === "waiting" || d.status === "changes" ? "you" : d.status === "not_yet" ? "later" : "us";
  const publishState: StepState = view.publishedUrl ? "done" : view.canPublish ? "you" : "later";
  const invoice = view.results?.invoice;
  const invoiceState: StepState = !invoice ? "later" : invoice.status === "paid" ? "done" : invoice.status === "requested" ? "you" : "us";

  let n = 0;
  return (
    <div style={style} className="min-h-dvh">
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 -z-10 h-[420px] bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--violet)_26%,transparent),transparent_65%)]" />
      <header className="mx-auto flex max-w-3xl items-center justify-between gap-4 px-4 py-6 sm:px-8">
        {view.agency.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the agency's own logo, any host
          <img src={view.agency.logoUrl} alt={view.agency.name} className="h-9 max-w-[180px] object-contain" referrerPolicy="no-referrer" />
        ) : (
          <p className="text-lg font-semibold tracking-[-0.01em]">{view.agency.name}</p>
        )}
      </header>

      <main className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pb-20 sm:px-8">
        <section className="pt-4">
          <p className="eyebrow">{t("eyebrow")}</p>
          <h1 className="display mt-4 text-[clamp(34px,6vw,60px)]">{t("hello", { name: first })}</h1>
          <p className="mt-4 max-w-2xl text-pretty text-lg text-muted">{t(view.reward === "product" ? "intro" : view.reward === "visit" ? "introVisit" : "introOther", { brand: view.brand, campaign: view.campaign.name })}</p>
          {view.closed ? <p className="mt-4 rounded-2xl border border-line-strong px-4 py-3 text-sm text-muted">{t("closed")}</p> : null}
        </section>

        <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              [t("facts.fee"), view.fee ? money(view.fee.amount, view.fee.currency) : t("facts.gifting")],
              [t("facts.code"), view.discount ? `${view.discount.code} · −${view.discount.percent}%` : "—"],
              [t("facts.draftDue"), date(view.draftDueAt)],
              [t("facts.publishDue"), date(view.publishDueAt)],
            ] as const
          ).map(([label, value]) => (
            <div key={label} className="card min-w-0 px-4 py-3">
              <dt className="eyebrow text-[10px]">{label}</dt>
              <dd className="mt-1 break-words font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        {view.campaign.formats.length ? <p className="-mt-4 text-sm text-muted">{t("formats", { formats: view.campaign.formats.join(" · ") })}</p> : null}

        <ol className="flex flex-col gap-4">
          {firstStep === "address" ? (
            <Step n={++n} title={t("details.title")} state={detailsState}>
              {view.addressLocked ? (
                <>
                  <p className="whitespace-pre-line rounded-xl bg-bg/60 px-3 py-2 text-sm">{view.address}</p>
                  <p className="text-sm text-muted">{t("details.locked")}</p>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">{t("details.hint")}</p>
                  <DetailsForm view={view} send={send} />
                </>
              )}
            </Step>
          ) : firstStep === "visit" ? (
            <Step n={++n} title={t("visit.title")} state={detailsState}>
              {view.where ? <p className="text-sm text-muted">{t("visit.where", { where: view.where })}</p> : null}
              {view.bookingLocked && view.booking ? (
                <>
                  <p className="rounded-xl bg-bg/60 px-3 py-2 text-sm font-medium first-letter:uppercase">{slotLabel(view.booking)}</p>
                  <p className="text-sm text-muted">{t("visit.locked")}</p>
                </>
              ) : (
                <>
                  <p className="text-sm text-muted">{t("visit.hint")}</p>
                  <BookingForm view={view} send={send} />
                </>
              )}
            </Step>
          ) : null}

          <Step n={++n} title={t("contract.title")} state={contractState}>
            {view.contract.status === "sent" && view.contract.text ? (
              <ContractBox text={view.contract.text} send={send} />
            ) : view.contract.status === "accepted" ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">{t("contract.accepted")}</summary>
                <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl border border-line bg-bg/60 p-4 font-sans text-sm">{view.contract.text}</pre>
              </details>
            ) : (
              <p className="text-sm text-muted">{t(detailsDone ? "contract.preparing" : firstStep === "visit" ? "contract.afterVisit" : "contract.afterDetails")}</p>
            )}
          </Step>

          <Step n={++n} title={t("brief.title")} state={briefState}>
            {view.brief ? <Linkified text={view.brief} className="rounded-xl bg-bg/60 px-4 py-3 text-sm leading-relaxed" /> : <p className="text-sm text-muted">{t("brief.later")}</p>}
            {view.brief && (view.trackedLink || view.access) ? (
              <dl className="grid gap-2 text-sm sm:grid-cols-2">
                {view.trackedLink ? (
                  <div className="rounded-xl border border-line px-3 py-2">
                    <dt className="eyebrow text-[10px]">{t("brief.link")}</dt>
                    <dd className="mt-1 break-all font-mono">{view.trackedLink}</dd>
                    <dd className="mt-1 text-xs text-subtle">{t("brief.linkHint")}</dd>
                  </div>
                ) : null}
                {view.access ? (
                  <div className="rounded-xl border border-line px-3 py-2">
                    <dt className="eyebrow text-[10px]">{t("brief.access")}</dt>
                    <dd className="mt-1 break-all font-mono">{view.access}</dd>
                  </div>
                ) : null}
              </dl>
            ) : null}
          </Step>

          {view.collab !== "event" ? (
          <Step n={++n} title={t(view.collab === "ugc" ? "draft.titleUgc" : "draft.title")} state={draftState}>
            {d.status === "changes" && d.feedback ? (
              <div className="rounded-xl border border-violet/40 bg-violet/10 px-4 py-3 text-sm">
                <p className="eyebrow mb-1 text-[10px]">{t("draft.feedback")}</p>
                <Linkified text={d.feedback} />
              </div>
            ) : null}
            {d.status === "waiting" || d.status === "changes" ? (
              <TextForm type="draft" send={send} label={t(d.status === "changes" ? "draft.newVersion" : view.collab === "ugc" ? "draft.labelUgc" : "draft.label")} placeholder={t("draft.placeholder")} button={t("draft.send")} />
            ) : (
              <p className="text-sm text-muted">{t(view.collab === "ugc" && d.status === "approved" ? "draft.status.delivered" : `draft.status.${d.status}`)}</p>
            )}
            {d.submissions.length ? (
              <details className="text-sm">
                <summary className="cursor-pointer text-muted">{t("draft.history", { count: d.submissions.length })}</summary>
                <ul className="mt-2 flex flex-col gap-2">
                  {d.submissions.map((s) => (
                    <li key={s.at} className="rounded-xl bg-bg/60 px-3 py-2">
                      <p className="mb-1 text-xs text-subtle">{date(s.at)}</p>
                      <Linkified text={s.text} />
                    </li>
                  ))}
                </ul>
              </details>
            ) : null}
          </Step>
          ) : null}

          {view.collab !== "ugc" ? (
          <Step n={++n} title={t("publish.title")} state={publishState}>
            {view.publishedUrl ? (
              <a href={view.publishedUrl} target="_blank" rel="noreferrer noopener" className="break-all text-sm text-violet underline underline-offset-4">
                {view.publishedUrl}
              </a>
            ) : view.canPublish ? (
              <>
                <p className="text-sm text-muted">{t("publish.hint", { date: date(view.publishDueAt) })}</p>
                <PublishForm send={send} />
              </>
            ) : (
              <p className="text-sm text-muted">{t(view.collab === "event" ? "publish.laterEvent" : "publish.later")}</p>
            )}
          </Step>
          ) : null}

          {view.billing ? (
            <Step n={++n} title={t("billing.title")} state={view.billing.payee && view.billing.docs.every((d) => d.done) ? "done" : "you"}>
              <p className="text-sm text-muted">{t("billing.hint")}</p>
              <BillingStep billing={view.billing} send={send} />
            </Step>
          ) : null}

          {view.results && view.collab !== "ugc" ? (
            <Step n={++n} title={t("stats.title")} state={view.results.stats.length ? "done" : "you"}>
              <p className="text-sm text-muted">{t("stats.hint")}</p>
              {view.results.stats.length ? (
                <ul className="flex flex-col gap-1 text-sm">
                  {view.results.stats.map((s) => (
                    <li key={s.at} className="text-muted">
                      {date(s.at)}: {[s.views !== null ? `${t("stats.views")} ${s.views}` : "", s.likes !== null ? `${t("stats.likes")} ${s.likes}` : "", s.comments !== null ? `${t("stats.comments")} ${s.comments}` : ""].filter(Boolean).join(" · ")}
                    </li>
                  ))}
                </ul>
              ) : null}
              <StatsForm send={send} />
            </Step>
          ) : null}

          {view.fee ? (
            <Step n={++n} title={t("invoice.title")} state={invoiceState}>
              {invoice?.status === "requested" ? (
                <>
                  <p className="text-sm text-muted">{t("invoice.hint", { amount: money(invoice.amount ?? view.fee.amount, invoice.currency ?? view.fee.currency) })}</p>
                  <InvoiceForm send={send} />
                </>
              ) : (
                <p className="text-sm text-muted">{t(`invoice.status.${invoice?.status ?? "later"}`, { file: invoice?.fileName ?? "" })}</p>
              )}
            </Step>
          ) : null}
        </ol>

        <section aria-labelledby="portal-messages" className="flex flex-col gap-4">
          <h2 id="portal-messages" className="text-2xl font-semibold tracking-[-0.01em]">
            {t("messages.title")}
          </h2>
          <TextForm type="message" send={send} rows={3} label={t("messages.label")} placeholder={t("messages.placeholder")} button={t("messages.send")} />
          {view.messages.length ? (
            <details className="text-sm">
              <summary className="cursor-pointer text-muted">{t("messages.history", { count: view.messages.length })}</summary>
              <ol className="mt-3 flex flex-col gap-2">
                {view.messages.map((m, i) => (
                  <li key={`${m.at}-${i}`} className={`rounded-xl border p-3 ${m.direction === "in" ? "border-line bg-surface sm:ml-12" : "border-line-strong bg-white/[0.04] sm:mr-12"}`}>
                    <p className="mb-1 text-xs text-subtle">
                      {m.direction === "in" ? t("messages.you") : view.agency.name} · {date(m.at)}
                    </p>
                    <Linkified text={m.body} />
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </section>

        <footer className="border-t border-line pt-6 text-sm text-subtle">
          {t("footer", { agency: view.agency.name })}{" "}
          <a href={`/${locale}/privacy`} className="underline underline-offset-4 hover:text-fg">
            {t("privacy")}
          </a>
        </footer>
      </main>
    </div>
  );
}
