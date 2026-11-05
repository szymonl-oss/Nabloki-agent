import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { createInvite, endSessionsOf, inviteLink, listInvites, listUsers, normalizeEmail } from "@/lib/auth";
import { kvDelete } from "@/lib/kv";
import { listRunsByWorkspace, updateRun } from "@/lib/store";
import { updateWorkspace } from "@/lib/workspace";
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

const removeSchema = z.union([z.object({ email: z.email().max(254) }), z.object({ code: z.string().min(1).max(200) })]);

/**
 * Owners take someone off the team (signed out everywhere, account removed) or cancel an
 * invitation that hasn't been used yet.
 */
export async function DELETE(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = removeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  if ("code" in parsed.data) {
    const code = parsed.data.code;
    const invite = (await listInvites()).find((i) => i.code === code && i.workspaceId === ws.workspace.id && !i.usedBy);
    if (!invite) return Response.json({ error: "not_found" }, { status: 404 });
    await kvDelete("invites", invite.code);
    return Response.json({ removed: true });
  }

  const email = normalizeEmail(parsed.data.email);
  const member = (await listUsers()).find((u) => u.email === email && u.workspaceId === ws.workspace.id);
  if (!member) return Response.json({ error: "not_found" }, { status: 404 });
  if (member.email === ws.user.email || member.workspaceRole === "owner") return Response.json({ error: "cannot_remove_owner" }, { status: 400 });

  await endSessionsOf(member.email);
  await kvDelete("users", member.email);

  // Someone who has left can't approve agreements or fees any more: those rules go back to the owner.
  const rules = ws.workspace.approvals;
  if (rules && (rules.contract?.toLowerCase() === email || rules.spend?.by.toLowerCase() === email)) {
    const approvals = { contract: rules.contract?.toLowerCase() === email ? null : rules.contract, spend: rules.spend?.by.toLowerCase() === email ? null : rules.spend };
    await updateWorkspace(ws.workspace.id, { approvals });
    for (const run of await listRunsByWorkspace(ws.workspace.id))
      if (run.outreach)
        await updateRun(run.id, (r) => {
          if (r.outreach) r.outreach.settings.approvals = approvals;
        });
  }
  return Response.json({ removed: true });
}
