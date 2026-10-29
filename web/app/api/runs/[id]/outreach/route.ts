import { after } from "next/server";
import { z } from "zod";
import { checkAccess } from "@/lib/guard";
import { OutreachError, startOutreach, tick } from "@/lib/outreach/runner";
import { outreachSettingsSchema } from "@/lib/outreach/schemas";

export const maxDuration = 300;

const schema = z.object({
  creatorIds: z.array(z.string().max(64)).min(1).max(100),
  settings: outreachSettingsSchema,
});

/** Hands creators over to the negotiator (creates the outreach or adds to it). */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/outreach">) {
  const { id } = await params;
  if (checkAccess(request) !== "ok") return Response.json({ error: "code_required" }, { status: 401 });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  try {
    const run = await startOutreach(id, parsed.data.creatorIds, parsed.data.settings);
    after(() => tick(id));
    return Response.json(run, { status: 201 });
  } catch (err) {
    if (err instanceof OutreachError) {
      return Response.json({ error: err.message }, { status: err.message === "not_found" ? 404 : 409 });
    }
    throw err;
  }
}
