// Requests for a sales call from the landing page (the old waitlist table, with call details).
// Saved in Postgres (or a file without a database), announced on Slack and by email.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataDir, ensureTable, getSql } from "./db";

export type Signup = {
  email: string;
  brand: string;
  role: "brand" | "agency" | "other";
  locale: "pl" | "en";
  /** Call details (empty for old waitlist entries). */
  name?: string;
  phone?: string;
  preferred?: "morning" | "afternoon" | "any" | "";
};

export type StoredSignup = Signup & { createdAt: string };

const ensureWaitlistTable = () =>
  ensureTable("waitlist", async (sql) => {
    await sql`
      create table if not exists waitlist (
        email text primary key,
        brand text not null default '',
        role text not null,
        locale text not null,
        created_at timestamptz not null default now()
      )`;
    // Call details, added later: old rows keep working.
    await sql`alter table waitlist add column if not exists name text not null default ''`;
    await sql`alter table waitlist add column if not exists phone text not null default ''`;
    await sql`alter table waitlist add column if not exists preferred text not null default ''`;
  });

const file = () => path.join(dataDir(), "waitlist.json");
const readFileSignups = async (): Promise<StoredSignup[]> => JSON.parse(await readFile(file(), "utf8").catch(() => "[]"));

/** Local fallback when no DATABASE_URL is set, so `npm run dev` works without Postgres. */
async function saveToFile(signup: Signup) {
  await mkdir(path.dirname(file()), { recursive: true });
  const rest = (await readFileSignups()).filter((s) => s.email !== signup.email);
  rest.push({ ...signup, createdAt: new Date().toISOString() });
  await writeFile(file(), JSON.stringify(rest, null, 2));
}

const ROLE = { brand: "marka/sklep", agency: "agencja", other: "inne" } as const;
const WHEN = { morning: "rano", afternoon: "po południu", any: "obojętnie", "": "nie podano" } as const;

/** One line for the team: who wants a call and how to reach them. */
export function describeSignup(s: Signup) {
  return [
    `Nowa prośba o rozmowę: ${s.name || "(bez imienia)"} <${s.email}>`,
    `${s.brand || "brak nazwy firmy"} · ${ROLE[s.role]} · ${s.locale.toUpperCase()}`,
    `Telefon: ${s.phone || "nie podano"} · Kiedy: ${WHEN[s.preferred ?? ""]}`,
  ].join("\n");
}

async function notify(signup: Signup) {
  const text = describeSignup(signup);
  const url = process.env.SLACK_WEBHOOK_URL;
  if (url) {
    await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text }) }).catch((err) =>
      console.error("waitlist: slack notification failed", err),
    );
  }
  const to = process.env.NOTIFY_EMAIL?.trim();
  if (to) {
    const { mailerConfigured, sendMail } = await import("./outreach/mailer");
    if (mailerConfigured()) {
      await sendMail({ to, fromName: "Nabloki", subject: `Prośba o rozmowę: ${signup.brand || signup.email}`, text, replyTo: signup.email }).catch((err) =>
        console.error("waitlist: email notification failed", err),
      );
    }
  }
}

export async function saveSignup(signup: Signup) {
  const s = { ...signup, name: signup.name ?? "", phone: signup.phone ?? "", preferred: signup.preferred ?? "" };
  const client = getSql();
  if (client) {
    await ensureWaitlistTable();
    await client`
      insert into waitlist (email, brand, role, locale, name, phone, preferred)
      values (${s.email}, ${s.brand}, ${s.role}, ${s.locale}, ${s.name}, ${s.phone}, ${s.preferred})
      on conflict (email) do update
        set brand = excluded.brand, role = excluded.role, locale = excluded.locale,
            name = excluded.name, phone = excluded.phone, preferred = excluded.preferred, created_at = now()`;
  } else {
    await saveToFile(s);
  }
  await notify(s);
}

/** The latest requests, newest first (owner's panel). */
export async function listSignups(limit = 50): Promise<StoredSignup[]> {
  const client = getSql();
  if (client) {
    await ensureWaitlistTable();
    const rows = await client<{ email: string; brand: string; role: Signup["role"]; locale: Signup["locale"]; name: string; phone: string; preferred: Signup["preferred"]; created_at: Date }[]>`
      select email, brand, role, locale, name, phone, preferred, created_at from waitlist order by created_at desc limit ${limit}`;
    return rows.map((r) => ({ email: r.email, brand: r.brand, role: r.role, locale: r.locale, name: r.name, phone: r.phone, preferred: r.preferred, createdAt: new Date(r.created_at).toISOString() }));
  }
  return (await readFileSignups()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, limit);
}
