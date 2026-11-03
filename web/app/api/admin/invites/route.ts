import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { createInvite, inviteLink, listInvites } from "@/lib/auth";
import { requireUser } from "@/lib/auth/access";
import { mailerConfigured, sendMail } from "@/lib/outreach/mailer";

async function requireAdmin(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  return user;
}

export async function GET(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const invites = (await listInvites()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json({ invites }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({
  email: z.email().max(254).nullable().default(null),
  locale: contentLocale(),
  send: z.boolean().default(false),
});

export async function POST(request: Request) {
  const admin = await requireAdmin(request);
  if (admin instanceof Response) return admin;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  const invite = await createInvite(admin.email, parsed.data.email);
  const link = inviteLink(invite.code, parsed.data.locale);
  let sent = false;
  if (parsed.data.send && parsed.data.email && mailerConfigured()) {
    const pl = parsed.data.locale === "pl";
    await sendMail({
      to: parsed.data.email,
      fromName: "Nabloki",
      subject: pl ? "Zaproszenie do Nabloki" : "Your invitation to Nabloki",
      text: pl
        ? `Cześć! Zapraszamy Cię do wczesnego dostępu do Nabloki, agenta do influencer marketingu.\n\nZałóż konto tutaj:\n${link}`
        : `Hi! You're invited to early access to Nabloki, the influencer marketing agent.\n\nCreate your account here:\n${link}`,
    })
      .then(() => (sent = true))
      .catch((err) => console.error("invite email failed", err));
  }
  return Response.json({ invite, link, sent }, { status: 201 });
}
