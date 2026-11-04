import { storageProblem } from "@/lib/db";
import { z } from "zod";
import { contentLocale, uiLocaleOf } from "@/lib/locale";
import { AuthError, createSession, register, sendVerification, sessionCookie, toPublic, tooManyAttempts } from "@/lib/auth";
import { clientIp, isPublicUrl, normalizeInputUrl, rateLimit } from "@/lib/guard";
import { reportError } from "@/lib/monitoring";

const schema = z.object({
  email: z.email().max(254),
  password: z.string().max(200),
  name: z.string().trim().min(1).max(120),
  invite: z.string().trim().max(64).nullable().default(null).transform((v) => v || null),
  kind: z.enum(["brand", "agency"]).optional(),
  company: z.string().trim().max(120).nullable().default(null),
  url: z
    .string()
    .trim()
    .max(500)
    .nullable()
    .default(null)
    .transform((v) => (v ? normalizeInputUrl(v) : null))
    .refine((v) => v === null || isPublicUrl(v), "invalid_url"),
  locale: contentLocale(),
  /** The interface language as chosen (e.g. "de"): the confirmation email comes in it. */
  ui: z.string().max(8).optional(),
});

export async function POST(request: Request) {
  const problem = storageProblem();
  if (problem) return Response.json({ error: problem }, { status: 503 });
  const ip = clientIp(request);
  if (tooManyAttempts(`register:${ip}`, 10)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: parsed.error.issues.some((i) => i.message === "invalid_url") ? "invalid_url" : "invalid_input" }, { status: 400 });
  // Open sign-ups: a few new accounts per address and day, across all server instances.
  if (!parsed.data.invite && !(await rateLimit(`signup:${ip}`, 5))) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  try {
    const user = await register(parsed.data);
    const needsVerification = user.emailVerifiedAt === null;
    if (needsVerification) await sendVerification(user, parsed.data.ui ? uiLocaleOf(parsed.data.ui) : parsed.data.locale).catch((err) => reportError(err, { where: "verification email" }));
    const raw = await createSession(user);
    return Response.json({ user: toPublic(user), needsVerification }, { status: 201, headers: { "Set-Cookie": sessionCookie(raw) } });
  } catch (err) {
    if (err instanceof AuthError) {
      // No invitation and no ADMIN_EMAIL set: nobody can make the first account yet.
      const setup = err.message === "invite_invalid" && !parsed.data.invite && !process.env.ADMIN_EMAIL?.trim();
      return Response.json({ error: setup ? "admin_email_missing" : err.message }, { status: 400 });
    }
    throw err;
  }
}
