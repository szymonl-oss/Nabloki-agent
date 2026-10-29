import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { updateRun } from "@/lib/store";

const schema = z.object({
  kind: z.enum(["campaign", "creator"]),
  id: z.string().min(1).max(64),
  vote: z.enum(["up", "down"]).nullable(),
  reason: z.string().trim().max(500).nullable().default(null),
});

export async function PATCH(request: Request, { params }: RouteContext<"/api/runs/[id]/feedback">) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;

  const { kind, id: itemId, vote, reason } = parsed.data;
  let found = false;
  const run = await updateRun(id, (r) => {
    const list = kind === "campaign" ? r.campaigns : r.creators;
    const item = list.find((x) => x.id === itemId);
    if (!item) return;
    found = true;
    item.vote = vote;
    item.reason = vote ? reason || null : null;
  });
  if (!found) return Response.json({ error: "item_not_found" }, { status: 404 });
  return Response.json(run);
}
