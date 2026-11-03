import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { createInvite, inviteLink, listInvites, listUsers } from "@/lib/auth";
import { requireWorkspace } from "@/lib/auth/access";
import { mailerConfigured, sendMail } from "@/lib/outreach/mailer";

/** Team members and pending teammate invitations. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [users, invites] = await Promise.all([listUsers(), listInvites()]);
  return Response.json(
    {
      members: users
        .filter((u) => u.workspaceId === ws.workspace.id)
        .map((u) => ({ email: u.email, name: u.name, role: u.workspaceRole ?? "member" })),
      invites: invites.filter((i) => i.workspaceId === ws.workspace.id && !i.usedBy).map((i) => ({ code: i.code, email: i.email, createdAt: i.createdAt })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const schema = z.object({
  email: z.email().max(254).nullable().default(null),
  locale: contentLocale(),
  send: z.boolean().default(false),
});

/** Owners invite teammates into their agency. */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  const invite = await createInvite(ws.user.email, parsed.data.email, ws.workspace.id);
  const link = inviteLink(invite.code, parsed.data.locale);
  let sent = false;
  if (parsed.data.send && parsed.data.email && mailerConfigured()) {
    const pl = parsed.data.locale === "pl";
    sent = await sendMail({
      to: parsed.data.email,
      fromName: ws.workspace.name,
      subject: pl ? `Zaproszenie do zespołu ${ws.workspace.name} w Nabloki` : `Join ${ws.workspace.name} on Nabloki`,
      text: pl
        ? `${ws.user.name} zaprasza Cię do zespołu ${ws.workspace.name} w Nabloki.\n\nZałóż konto tutaj:\n${link}`
        : `${ws.user.name} invited you to the ${ws.workspace.name} team on Nabloki.\n\nCreate your account here:\n${link}`,
    })
      .then(() => true)
      .catch((err) => {
        console.error("teammate invite email failed", err);
        return false;
      });
  }
  return Response.json({ invite, link, sent }, { status: 201 });
}
