import { z } from "zod";
import { contentLocale, uiLocaleOf } from "@/lib/locale";
import { currentUser, sendVerification } from "@/lib/auth";
import { rateLimit } from "@/lib/guard";

const schema = z.object({ locale: contentLocale(), ui: z.string().max(8).optional() });

/** Sends the confirmation link again (a few times an hour). */
export async function POST(request: Request) {
  const user = await currentUser(request);
  if (!user) return Response.json({ error: "unauthorized" }, { status: 401 });
  if (user.emailVerifiedAt !== null) return Response.json({ error: "already_verified" }, { status: 409 });
  if (!(await rateLimit(`verify-resend:${user.email}`, 3, 3_600_000))) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const { locale, ui } = schema.parse(await request.json().catch(() => ({})));
  await sendVerification(user, ui ? uiLocaleOf(ui) : locale);
  return Response.json({ sent: true });
}
