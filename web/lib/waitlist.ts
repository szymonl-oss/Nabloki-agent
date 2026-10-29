import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import postgres from "postgres";

export type Signup = {
  email: string;
  brand: string;
  role: "brand" | "agency" | "other";
  locale: "pl" | "en";
};

let sql: postgres.Sql | null = null;
let tableReady: Promise<unknown> | null = null;

function db() {
  if (!process.env.DATABASE_URL) return null;
  sql ??= postgres(process.env.DATABASE_URL, { max: 3 });
  tableReady ??= sql`
    create table if not exists waitlist (
      email text primary key,
      brand text not null default '',
      role text not null,
      locale text not null,
      created_at timestamptz not null default now()
    )`;
  return sql;
}

/** Local fallback when no DATABASE_URL is set, so `npm run dev` works without Postgres. */
async function saveToFile(signup: Signup) {
  const file = path.join(process.cwd(), ".data", "waitlist.json");
  await mkdir(path.dirname(file), { recursive: true });
  const existing: (Signup & { createdAt: string })[] = JSON.parse(
    await readFile(file, "utf8").catch(() => "[]"),
  );
  const rest = existing.filter((s) => s.email !== signup.email);
  rest.push({ ...signup, createdAt: new Date().toISOString() });
  await writeFile(file, JSON.stringify(rest, null, 2));
}

async function notifySlack(signup: Signup) {
  const url = process.env.SLACK_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: `Nowy zapis na waitlistę: ${signup.email} (${signup.brand || "brak marki"}, ${signup.role}, ${signup.locale})`,
      }),
    });
  } catch (err) {
    console.error("waitlist: slack notification failed", err);
  }
}

export async function saveSignup(signup: Signup) {
  const client = db();
  if (client) {
    await tableReady;
    await client`
      insert into waitlist (email, brand, role, locale)
      values (${signup.email}, ${signup.brand}, ${signup.role}, ${signup.locale})
      on conflict (email) do update
        set brand = excluded.brand, role = excluded.role, locale = excluded.locale`;
  } else {
    await saveToFile(signup);
  }
  await notifySlack(signup);
}
