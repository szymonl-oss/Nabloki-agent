import { z } from "zod";
import { listUsers } from "@/lib/auth";
import { listRunsByWorkspace, updateRun } from "@/lib/store";
import { requireWorkspace } from "@/lib/auth/access";
import { SESSION_COOKIE } from "@/lib/auth";
import { deleteWorkspaceData } from "@/lib/privacy/workspace";
import { updateWorkspace } from "@/lib/workspace";
import { accessForWorkspace } from "@/lib/billing";
import { onboardingStatus } from "@/lib/workspace/onboarding";

export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  return Response.json(
    {
      workspace: { ...ws.workspace, billing: undefined },
      role: ws.user.workspaceRole ?? "member",
      onboarding: await onboardingStatus(ws.workspace),
      access: await accessForWorkspace(ws.workspace.id).then((a) => ({ ...a, clientLimit: Number.isFinite(a.clientLimit) ? a.clientLimit : null })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const schema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  logoUrl: z.string().url().max(500).refine((u) => u.startsWith("https://"), "https only").nullable().optional(),
  /** Welcome steps finished or skipped. */
  onboarded: z.literal(true).optional(),
  /** Hide the "getting started" list. */
  hideChecklist: z.literal(true).optional(),
  /** Who else approves agreements and large fees (members of this account). */
  approvals: z
    .object({
      contract: z.email().max(254).nullable(),
      spend: z.object({ above: z.number().min(0).max(10_000_000), currency: z.string().trim().toUpperCase().length(3), by: z.email().max(254) }).nullable(),
    })
    .optional(),
  /** Holiday: no new conversations or reminders until the end of this day (null: back at work). */
  away: z.object({ until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).nullable().optional(),
  /** Minutes a day for Nabloki: the agent paces new conversations to fit. */
  timeBudgetMin: z.number().int().min(5).max(480).optional(),
  /** The account's time zone, detected in the browser. */
  timeZone: z
    .string()
    .max(64)
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    })
    .optional(),
});

/** Agency name and the look of the client-facing pages (owners only). */
export async function PATCH(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const { onboarded, hideChecklist, ...fields } = parsed.data;
  const now = new Date().toISOString();
  // Approvers must be people in this account; every campaign follows the new rules at once.
  if (fields.approvals) {
    const members = new Set((await listUsers()).filter((u) => u.workspaceId === ws.workspace.id).map((u) => u.email.toLowerCase()));
    const named = [fields.approvals.contract, fields.approvals.spend?.by].filter((x): x is string => Boolean(x));
    if (named.some((e) => !members.has(e.toLowerCase()))) return Response.json({ error: "not_a_member" }, { status: 400 });
    for (const run of await listRunsByWorkspace(ws.workspace.id))
      if (run.outreach)
        await updateRun(run.id, (r) => {
          if (r.outreach) r.outreach.settings.approvals = fields.approvals;
        });
  }
  const { away, ...rest } = fields;
  const workspace = await updateWorkspace(ws.workspace.id, {
    ...rest,
    ...(away !== undefined ? { away: away ? { until: away.until, since: now } : null } : {}),
    ...(onboarded ? { onboardedAt: now } : {}),
    ...(hideChecklist ? { checklistHiddenAt: now } : {}),
  });
  return Response.json({ workspace: workspace ? { ...workspace, billing: undefined } : null });
}

const deleteSchema = z.object({ confirm: z.string().max(200) });

/** Deletes the agency and everything it owns (owners only, typing the agency's name). */
export async function DELETE(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.user.workspaceRole !== "owner") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = deleteSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || parsed.data.confirm.trim() !== ws.workspace.name) return Response.json({ error: "confirm_mismatch" }, { status: 400 });
  const result = await deleteWorkspaceData(ws.workspace.id);
  const res = Response.json({ deleted: true, ...result });
  res.headers.append("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
  return res;
}
