import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { ActionError, undoDecision } from "@/lib/outreach/actions";

const schema = z.object({ token: z.string().min(10).max(64) });

/** "Undo" right after a decision: the collaborations go back as they were, unless an email already left. */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/undo">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  try {
    return Response.json(await undoDecision(id, parsed.data.token, access.user.email));
  } catch (err) {
    if (err instanceof ActionError) return Response.json({ error: err.message }, { status: 409 });
    throw err;
  }
}
