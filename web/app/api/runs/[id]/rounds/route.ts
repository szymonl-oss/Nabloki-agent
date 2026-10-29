import { after } from "next/server";
import { z } from "zod";
import { prepareRound, RoundError } from "@/lib/agent/pipeline";
import { checkAccess, checkRateLimit } from "@/lib/guard";
import { getRun } from "@/lib/store";

export const maxDuration = 300;

const schema = z.discriminatedUnion("mode", [
  z.object({ mode: z.literal("more") }),
  z.object({ mode: z.literal("nothing_fits") }),
  z.object({ mode: z.literal("retry") }),
  z.object({
    mode: z.literal("answers"),
    answers: z.array(z.object({ questionId: z.string(), answer: z.string().max(1000) })).max(10),
  }),
  z.object({ mode: z.literal("correction"), correction: z.string().trim().min(3).max(1000) }),
]);

export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/rounds">) {
  const { id } = await params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  if (checkAccess(request) !== "ok") return Response.json({ error: "code_required" }, { status: 401 });
  const run = await getRun(id);
  if (!run) return Response.json({ error: "not_found" }, { status: 404 });
  if (!run.demo && !checkRateLimit(request)) return Response.json({ error: "rate_limited" }, { status: 429 });

  try {
    const work = await prepareRound(id, parsed.data);
    after(work);
  } catch (err) {
    if (err instanceof RoundError) {
      const status = err.message === "not_found" ? 404 : 409;
      return Response.json({ error: err.message }, { status });
    }
    throw err;
  }
  return Response.json(await getRun(id), { status: 202 });
}
