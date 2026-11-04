import { connection } from "next/server";
import { secretsEnabled } from "@/lib/crypto";
import { billingEnabled } from "@/lib/billing";
import { getSql } from "@/lib/db";
import { apiDirectEnabled } from "@/lib/agent/apidirect";
import { jevMode } from "@/lib/agent/jev";
import { aiConfigured, configuredProviders } from "@/lib/agent/providers";
import { managedMailEnabled } from "@/lib/outreach/managed";
import { mailerConfigured } from "@/lib/outreach/mailer";

/** For uptime monitors and deploy checks: is the app up, is the database reachable, what's configured. */
export async function GET() {
  // Checked on every request, never prerendered at build time.
  await connection();
  const sql = getSql();
  let database: "files" | "ok" | "error" = "files";
  if (sql) {
    try {
      await sql`select 1`;
      database = "ok";
    } catch {
      database = "error";
    }
  }
  const body = {
    ok: database !== "error",
    database,
    agent: aiConfigured() && process.env.NABLOKI_DEMO !== "1" ? "live" : "demo",
    // Which AI providers have a key, in the order they're tried (never the keys).
    ai: configuredProviders(),
    jev: jevMode(),
    secrets: secretsEnabled(),
    billing: billingEnabled(),
    mailbox: mailerConfigured(),
    socialData: apiDirectEnabled(),
    managedMail: managedMailEnabled(),
    background: process.env.CRON_SECRET ? "cron" : "timer",
  };
  return Response.json(body, { status: body.ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
