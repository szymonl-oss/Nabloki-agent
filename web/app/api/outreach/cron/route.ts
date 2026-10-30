import { reportError } from "@/lib/monitoring";
import { tickAll } from "@/lib/outreach/runner";

export const maxDuration = 300;

/** For hosts without a long-running server (e.g. Vercel Cron): `Authorization: Bearer $CRON_SECRET`. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "unauthorized" }, { status: 401 });
  }
  try {
    await tickAll();
  } catch (err) {
    reportError(err, { where: "cron" });
    return Response.json({ ok: false }, { status: 500 });
  }
  return Response.json({ ok: true });
}
