"use client";

import { openNewClient } from "./NewClientDialog";
import { PhonePush } from "@/components/app/PhonePush";
import { AwayMode } from "./AwayMode";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "@/i18n/navigation";
import { buttonClass } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { useAgency } from "./AgencyContext";
import { Integrations } from "./Integrations";
import { fieldClass } from "./NewClientForm";
import { useCopy } from "@/components/ui/useCopy";
import { useMe } from "@/components/auth/useMe";

type Member = { email: string; name: string; role: "owner" | "member" };
type PendingInvite = { code: string; email: string | null; createdAt: string };

function Branding() {
  const t = useTranslations("agency.team");
  const toast = useToast();
  const { workspace, role, reload } = useAgency();
  const [name, setName] = useState(workspace?.name ?? "");
  const [color, setColor] = useState(workspace?.brandColor ?? "#8b5cf6");
  const [logo, setLogo] = useState(workspace?.logoUrl ?? "");
  const [state, setState] = useState<"idle" | "saved" | "error">("idle");
  const owner = role === "owner";

  async function save(e: FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/workspaces/current", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, brandColor: color, logoUrl: logo.trim() || null }),
    });
    setState(res.ok ? "saved" : "error");
    if (res.ok) {
      toast(t("saved"));
      reload();
    }
  }

  return (
    <form onSubmit={save} className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="branding-title">
      <div>
        <h2 id="branding-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("branding")}
        </h2>
        <p className="mt-1 text-sm text-muted">{t("brandingHint")}</p>
      </div>
      <fieldset disabled={!owner} className="grid gap-4 disabled:opacity-60 sm:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("name")}</span>
          <input className={`${fieldClass} h-11`} value={name} onChange={(e) => (setName(e.target.value), setState("idle"))} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("color")}</span>
          <input type="color" className="h-11 w-20 cursor-pointer rounded-xl border border-line-strong bg-bg/70 p-1" value={color} onChange={(e) => (setColor(e.target.value), setState("idle"))} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="text-sm text-muted">{t("logo")}</span>
          <input className={`${fieldClass} h-11`} value={logo} placeholder="https://…/logo.png" inputMode="url" onChange={(e) => (setLogo(e.target.value), setState("idle"))} />
        </label>
      </fieldset>
      {owner ? (
        <div className="flex items-center gap-3">
          <button type="submit" className={buttonClass("primary")}>
            {t("save")}
          </button>
          <p role="status" className={`text-sm ${state === "error" ? "text-coral" : "text-success"}`}>
            {state === "saved" ? t("saved") : state === "error" ? t("saveError") : null}
          </p>
        </div>
      ) : (
        <p className="text-sm text-subtle">{t("ownerOnly")}</p>
      )}
    </form>
  );
}

/** Deleting the agency: typed confirmation, then everything is removed and you're signed out. */
type HabitView = { label: string; choices: { option: string; label: string }[] };

/** What the person usually chooses: it becomes the recommended button. Each habit can be reset. */
function HabitsSection() {
  const t = useTranslations("agency.team.habits");
  const [data, setData] = useState<{ habits: Record<string, HabitView>; usual: Record<string, { label: string; n: number; of: number } | null> } | null>(null);
  const load = () =>
    fetch("/api/habits", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setData(d))
      .catch(() => {});
  useEffect(() => {
    load();
  }, []);
  const reset = async (key: string | null) => {
    await fetch(`/api/habits${key ? `?key=${encodeURIComponent(key)}` : ""}`, { method: "DELETE" }).catch(() => null);
    load();
  };
  const entries = Object.entries(data?.habits ?? {});
  return (
    <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="habits-title">
      <h2 id="habits-title" className="text-lg font-semibold tracking-[-0.01em]">
        {t("title")}
      </h2>
      <p className="text-sm text-muted">{t("hint")}</p>
      {entries.length ? (
        <ul className="flex flex-col gap-2">
          {entries.map(([key, h]) => {
            const usual = data?.usual[key];
            return (
              <li key={key} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line px-3 py-2 text-sm">
                <span>
                  <span className="font-medium">{h.label}</span>
                  <span className="text-muted"> · {usual ? t("usual", { label: usual.label, n: usual.n, of: usual.of }) : t("noUsual", { n: h.choices.length })}</span>
                </span>
                <button type="button" onClick={() => reset(key)} className="text-xs text-coral underline-offset-4 hover:underline">
                  {t("reset")}
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-subtle">{t("empty")}</p>
      )}
    </section>
  );
}

/** Sign-ups, bookings and installs from creators' links: the key for the brand's site, and a paste box. */
function ConversionsSection() {
  const t = useTranslations("agency.team.conversions");
  const toast = useToast();
  const { role } = useAgency();
  const [key, setKey] = useState<string | null>(null);
  const [csv, setCsv] = useState("");
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState(false);
  const origin = typeof window === "undefined" ? "" : window.location.origin;
  const load = () =>
    fetch("/api/conversions/key", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { key: string } | null) => d && setKey(d.key))
      .catch(() => {});
  async function rotate() {
    if (!window.confirm(t("rotateConfirm"))) return;
    const res = await fetch("/api/conversions/key", { method: "POST" }).catch(() => null);
    if (res?.ok) setKey(((await res.json()) as { key: string }).key);
  }
  async function importCsv(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const res = await fetch("/api/conversions/import", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ csv }) }).catch(() => null);
    setBusy(false);
    if (!res?.ok) return toast(t("error"), "error");
    const r = (await res.json()) as { added: number; unknown: number; duplicate: number };
    toast(t("imported", { added: r.added, unknown: r.unknown, duplicate: r.duplicate }));
    if (r.added) setCsv("");
  }
  const example = `curl -X POST ${origin}/api/conversions \\\n  -H "Authorization: Bearer ${key ?? "…"}" \\\n  -H "Content-Type: application/json" \\\n  -d '{"ref":"<nbk>","type":"signup","id":"<your-id>"}'`;
  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="conversions-title">
      <div>
        <h2 id="conversions-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{t("hint")}</p>
      </div>
      <div className="flex flex-col gap-2 rounded-2xl border border-line p-4">
        <p className="text-sm font-medium">{t("siteTitle")}</p>
        <p className="text-sm text-muted">{t("siteHint")}</p>
        {shown && key ? (
          <>
            <pre className="overflow-x-auto whitespace-pre rounded-xl bg-bg/60 p-3 font-mono text-xs">{example}</pre>
            {role === "owner" ? (
              <button type="button" onClick={rotate} className="self-start text-xs text-coral underline-offset-4 hover:underline">
                {t("rotate")}
              </button>
            ) : null}
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              setShown(true);
              if (!key) load();
            }}
            className={buttonClass("secondary", "h-10 self-start px-4 text-sm")}
          >
            {t("show")}
          </button>
        )}
      </div>
      <form onSubmit={importCsv} className="flex flex-col gap-2 rounded-2xl border border-line p-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">{t("csvTitle")}</span>
          <span className="text-sm text-muted">{t("csvHint")}</span>
          <textarea className={`${fieldClass} py-2.5 font-mono text-sm`} rows={4} value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"k3x9p2a,signup\nk3x9p2a,booking,120"} />
        </label>
        <button type="submit" disabled={busy || !csv.trim()} className={buttonClass("primary", "self-start")}>
          {t("import")}
        </button>
      </form>
    </section>
  );
}

function DangerZone() {
  const t = useTranslations("agency.team.danger");
  const locale = useLocale();
  const { workspace } = useAgency();
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState(false);

  async function remove() {
    const res = await fetch("/api/workspaces/current", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm }) });
    if (!res.ok) return setError(true);
    // Say it happened, on a page that makes sense afterwards (the sign-in page, with a note).
    window.location.replace(`/${locale}/login?deleted=1`);
  }

  return (
    <section className="card flex flex-col gap-3 !border-coral/30 p-5 sm:p-6" aria-labelledby="danger-title">
      <h2 id="danger-title" className="text-lg font-semibold tracking-[-0.01em] text-coral">
        {t("title")}
      </h2>
      <p className="text-sm text-muted">{t("hint")}</p>
      <div className="flex flex-wrap gap-2">
        <input className={`${fieldClass} h-11 max-w-sm flex-1`} value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder={workspace?.name} aria-label={t("confirm")} />
        <button type="button" disabled={confirm.trim() !== workspace?.name} onClick={remove} className={buttonClass("secondary", "!border-coral/50 !text-coral")}>
          {t("delete")}
        </button>
      </div>
      {error ? <p className="text-sm text-coral">{t("error")}</p> : null}
    </section>
  );
}

/** A company with several brands: each has its own campaigns, settings and integrations. */
function BrandsSection() {
  const t = useTranslations("agency.team.brands");
  const { clients } = useAgency();
  return (
    <section className="card flex flex-col gap-3 p-5 sm:p-6" aria-labelledby="brands-title">
      <h2 id="brands-title" className="text-lg font-semibold tracking-[-0.01em]">
        {t("title")}
      </h2>
      <p className="text-sm text-muted">{t("hint")}</p>
      <ul className="flex flex-wrap gap-2">
        {(clients ?? []).map((c) => (
          <li key={c.id}>
            <Link href={`/app/c/${c.id}`} className="rounded-full border border-line px-3 py-1.5 text-sm hover:border-line-strong">
              {c.name}
            </Link>
          </li>
        ))}
      </ul>
      <button type="button" onClick={openNewClient} className={buttonClass("secondary", "h-10 self-start px-4 text-sm")}>
        {t("add")}
      </button>
    </section>
  );
}

/** Larger companies: who else approves agreements (legal) and terms above an amount (a manager). */
function ApprovalsSection({ members }: { members: Member[] | null }) {
  const t = useTranslations("agency.team.approvals");
  const toast = useToast();
  const { workspace, role, reload } = useAgency();
  const current = workspace?.approvals;
  const [contract, setContract] = useState(current?.contract ?? "");
  const [spendBy, setSpendBy] = useState(current?.spend?.by ?? "");
  const [above, setAbove] = useState(String(current?.spend?.above ?? ""));
  const [currency, setCurrency] = useState(current?.spend?.currency ?? "EUR");
  const [busy, setBusy] = useState(false);
  const owner = role === "owner";

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    const approvals = { contract: contract || null, spend: spendBy && Number(above) > 0 ? { above: Number(above), currency, by: spendBy } : null };
    const res = await fetch("/api/workspaces/current", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ approvals }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) {
      toast(t("saved"));
      reload();
    } else toast(t("error"), "error");
  }

  const select = `${fieldClass} h-11`;
  const people = members ?? [];
  return (
    <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="approvals-title">
      <div>
        <h2 id="approvals-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-muted">{t("hint")}</p>
      </div>
      <form onSubmit={save} className="flex flex-col gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("contract")}</span>
          <select disabled={!owner} value={contract} onChange={(e) => setContract(e.target.value)} className={select}>
            <option value="">{t("nobody")}</option>
            {people.map((m) => (
              <option key={m.email} value={m.email}>
                {m.name} ({m.email})
              </option>
            ))}
          </select>
        </label>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm text-muted">{t("spend")}</span>
          <div className="flex flex-wrap items-center gap-2">
            <input disabled={!owner} type="number" min={0} inputMode="numeric" aria-label={t("above")} placeholder={t("above")} value={above} onChange={(e) => setAbove(e.target.value)} className={`${fieldClass} h-11 w-32`} />
            <input disabled={!owner} aria-label={t("currency")} maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} className={`${fieldClass} h-11 w-20 uppercase`} />
            <select disabled={!owner} aria-label={t("spendBy")} value={spendBy} onChange={(e) => setSpendBy(e.target.value)} className={`${select} min-w-48 flex-1`}>
              <option value="">{t("nobody")}</option>
              {people.map((m) => (
                <option key={m.email} value={m.email}>
                  {m.name} ({m.email})
                </option>
              ))}
            </select>
          </div>
        </div>
        <p className="text-xs text-subtle">{t("how")}</p>
        {owner ? (
          <button type="submit" disabled={busy} className={buttonClass("primary", "self-start")}>
            {t("save")}
          </button>
        ) : (
          <p className="text-xs text-subtle">{t("ownerOnly")}</p>
        )}
      </form>
    </section>
  );
}

export function TeamRoom() {
  const t = useTranslations("agency.team");
  const copy = useCopy();
  const toast = useToast();
  const locale = useLocale();
  const { workspace, role } = useAgency();
  const me = useMe();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [invites, setInvites] = useState<PendingInvite[]>([]);
  const [email, setEmail] = useState("");
  const [send, setSend] = useState(true);
  const [result, setResult] = useState<{ link: string; sent: boolean } | null>(null);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/workspaces/current/members", { cache: "no-store" });
    if (!res.ok) return;
    const data = (await res.json()) as { members: Member[]; invites: PendingInvite[] };
    setMembers(data.members);
    setInvites(data.invites);
  }, []);

  async function remove(body: { email: string } | { code: string }, confirmText: string, done: string) {
    if (!window.confirm(confirmText)) return;
    const res = await fetch("/api/workspaces/current/members", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    if (!res?.ok) return toast(t("removeError"), "error");
    toast(done);
    load();
  }

  useEffect(() => {
    let alive = true;
    const first = () => alive && load();
    first();
    return () => {
      alive = false;
    };
  }, [load]);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setError(false);
    setCopied(false);
    const res = await fetch("/api/workspaces/current/members", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email.trim() || null, locale, send: send && Boolean(email.trim()) }),
    });
    if (!res.ok) return setError(true);
    const data = (await res.json()) as { link: string; sent: boolean };
    setResult(data);
    setEmail("");
    load();
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-8 px-4 pt-10 pb-20 sm:px-8">
      <header>
        <p className="eyebrow">{workspace?.name}</p>
        <h1 className="display mt-3 text-[clamp(34px,5vw,56px)]">{t("title")}</h1>
        <p className="mt-3 text-muted">{t("subtitle")}</p>
      </header>

      {me?.role === "admin" ? (
        <section className="card flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6" aria-labelledby="admin-title">
          <div>
            <h2 id="admin-title" className="text-lg font-semibold tracking-[-0.01em]">
              {t("admin.title")}
            </h2>
            <p className="mt-1 text-sm text-muted">{t("admin.hint")}</p>
          </div>
          <Link href="/app/admin" className={buttonClass("secondary", "h-10 shrink-0 px-4 text-sm")}>
            {t("admin.open")}
          </Link>
        </section>
      ) : null}

      {workspace ? <Branding key={workspace.id} /> : null}

      <Integrations clientId={null} />

      {workspace?.kind === "brand" ? <BrandsSection /> : null}
      {/* Remounts when the saved rules arrive, so the form starts from them. */}
      <ApprovalsSection key={JSON.stringify(workspace?.approvals ?? null)} members={members} />
      <ConversionsSection />
      <HabitsSection />
      <section className="card p-5 sm:p-6">
        <PhonePush variant="row" />
      </section>
      <AwayMode variant="settings" />

      <section className="card flex flex-col gap-4 p-5 sm:p-6" aria-labelledby="members-title">
        <h2 id="members-title" className="text-lg font-semibold tracking-[-0.01em]">
          {t("members")}
        </h2>
        <p className="-mt-2 text-sm text-muted">{t("membersHint")}</p>
        {members === null ? (
          <div className="h-16 animate-pulse rounded-xl bg-white/[0.03]" />
        ) : (
          <ul className="flex flex-col divide-y divide-line">
            {members.map((m) => (
              <li key={m.email} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium">{m.name}</span>
                  <span className="block truncate text-subtle">{m.email}</span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full border border-line px-2.5 py-0.5 text-xs text-muted">{t(`roles.${m.role}`)}</span>
                  {role === "owner" && m.role !== "owner" && m.email !== me?.email ? (
                    <button type="button" onClick={() => remove({ email: m.email }, t("removeConfirm", { name: m.name }), t("removed", { name: m.name }))} className="rounded-full px-2 py-1 text-xs text-subtle hover:bg-white/5 hover:text-coral">
                      {t("remove")}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
            {invites.map((i) => (
              <li key={i.code} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                <span className="truncate text-muted">{i.email ?? t("anyone")}</span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="rounded-full border border-dashed border-line-strong px-2.5 py-0.5 text-xs text-subtle">{t("pending")}</span>
                  {role === "owner" ? (
                    <button type="button" onClick={() => remove({ code: i.code }, t("cancelInviteConfirm"), t("inviteCancelled"))} className="rounded-full px-2 py-1 text-xs text-subtle hover:bg-white/5 hover:text-coral">
                      {t("cancelInvite")}
                    </button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}

        {role === "owner" ? (
          <form onSubmit={invite} className="flex flex-col gap-3 border-t border-line pt-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-sm text-muted">{t("inviteEmail")}</span>
              <input type="email" className={`${fieldClass} h-11`} value={email} onChange={(e) => setEmail(e.target.value)} placeholder="anna@agencja.pl" />
            </label>
            <label className="flex items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={send} onChange={(e) => setSend(e.target.checked)} className="size-4 accent-[var(--violet)]" />
              {t("sendEmail")}
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={buttonClass("primary")}>
                {t("invite")}
              </button>
              {error ? <p className="text-sm text-coral">{t("inviteError")}</p> : null}
            </div>
            {result ? (
              <div className="flex flex-col gap-2 rounded-2xl border border-success/30 bg-success/5 p-4 text-sm">
                <p className="text-success">{result.sent ? t("sent") : t("shareLink")}</p>
                <div className="flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-lg bg-bg/70 px-3 py-2 font-mono text-xs">{result.link}</code>
                  <button
                    type="button"
                    onClick={async () => { if (await copy(result.link, t("copied"))) setCopied(true); }}
                    className={buttonClass("secondary", "h-9 shrink-0 px-3 text-sm")}
                  >
                    {copied ? t("copied") : t("copy")}
                  </button>
                </div>
              </div>
            ) : null}
          </form>
        ) : null}
      </section>

      {/* Last on the page: the one thing here that can't be undone. */}
      {role === "owner" ? <DangerZone /> : null}
    </div>
  );
}
