import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { createReset, tooManyAttempts } from "@/lib/auth";
import { clientIp } from "@/lib/guard";
import { mailerConfigured, sendMail } from "@/lib/outreach/mailer";
import { siteUrl } from "@/lib/site";

const schema = z.object({ email: z.string().max(254), locale: contentLocale() });

/** Always answers the same way, so it can't be used to check which emails have accounts. */
export async function POST(request: Request) {
  if (tooManyAttempts(`forgot:${clientIp(request)}`, 5)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  if (!mailerConfigured()) return Response.json({ error: "mail_not_configured" }, { status: 503 });

  const raw = await createReset(parsed.data.email);
  if (raw) {
    const pl = parsed.data.locale === "pl";
    const link = `${siteUrl}/${parsed.data.locale}/reset?token=${raw}`;
    await sendMail({
      to: parsed.data.email.trim(),
      fromName: "Nabloki",
      subject: pl ? "Ustaw nowe hasło do Nabloki" : "Set a new Nabloki password",
      text: pl
        ? `Ktoś (mamy nadzieję, że Ty) poprosił o reset hasła. Link działa przez godzinę:\n\n${link}\n\nJeśli to nie Ty, zignoruj tę wiadomość.`
        : `Someone (hopefully you) asked to reset your password. The link works for an hour:\n\n${link}\n\nIf it wasn't you, ignore this email.`,
    }).catch((err) => console.error("reset email failed", err));
  }
  return Response.json({ ok: true });
}
