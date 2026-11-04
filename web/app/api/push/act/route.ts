import { z } from "zod";
import { tooManyAttempts } from "@/lib/auth";
import { reportError } from "@/lib/monitoring";
import { actOnPushToken } from "@/lib/push";

/**
 * A button pressed in a phone notification. The signed token is the permission: one decision,
 * one option, one team member, for two days, and only while that decision still waits.
 */
export async function POST(request: Request) {
  const parsed = z.object({ token: z.string().min(20).max(2000) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  if (tooManyAttempts(`push:${request.headers.get("x-forwarded-for") ?? "local"}`, 60)) return Response.json({ error: "too_many" }, { status: 429 });
  try {
    const out = await actOnPushToken(parsed.data.token);
    return Response.json(out, { status: out.result === "refused" ? 403 : 200 });
  } catch (err) {
    reportError(err, { where: "push action" });
    return Response.json({ error: "unexpected" }, { status: 500 });
  }
}
