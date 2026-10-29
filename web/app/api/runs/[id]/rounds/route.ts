import { after } from "next/server";
import { z } from "zod";
import { prepareRound, RoundError } from "@/lib/agent/pipeline";
import { requireRun } from "@/lib/auth/access";
import { checkRateLimit } from "@/lib/guard";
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

  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const { run, user } = access;
  if (!run.demo && user.role !== "admin" && !checkRateLimit(new Request(request.url, { headers: { "x-real-ip": `user:${user.id}` } }))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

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
