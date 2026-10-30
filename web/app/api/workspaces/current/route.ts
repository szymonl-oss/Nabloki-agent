import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { updateWorkspace } from "@/lib/workspace";
import { onboardingStatus } from "@/lib/workspace/onboarding";

export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  return Response.json(
    { workspace: ws.workspace, role: ws.user.workspaceRole ?? "member", onboarding: await onboardingStatus(ws.workspace) },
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
  const workspace = await updateWorkspace(ws.workspace.id, {
    ...fields,
    ...(onboarded ? { onboardedAt: now } : {}),
    ...(hideChecklist ? { checklistHiddenAt: now } : {}),
  });
  return Response.json({ workspace });
}
