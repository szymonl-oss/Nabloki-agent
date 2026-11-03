import { after } from "next/server";
import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { approveBatch, BATCHES } from "@/lib/decisions/batch";
import { tick } from "@/lib/outreach/runner";

const schema = z.object({ batch: z.enum(BATCHES as [string, ...string[]]), keys: z.array(z.string().min(1).max(200)).min(1).max(100) });

/** Approves the items of a pack the person reviewed and left checked. */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/decisions/batch">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const result = await approveBatch(id, parsed.data.batch as (typeof BATCHES)[number], parsed.data.keys, access.user.email);
  after(() => tick(id));
  return Response.json(result);
}
