import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { reportProblem } from "@/lib/pilot";

const schema = z.object({
  runId: z.string().min(1).max(64),
  dealId: z.string().max(64).nullable().default(null),
  decisionKey: z.string().min(1).max(200),
  title: z.string().max(300),
  excerpt: z.string().max(2000).default(""),
  note: z.string().trim().min(3).max(2000),
});

/** "Report a problem" on a decision card: what the agent got wrong, so it can be fixed. */
export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const access = await requireRun(request, parsed.data.runId);
  if (access instanceof Response) return access;
  const report = await reportProblem({ ...parsed.data, workspaceId: access.run.workspaceId ?? null, by: access.user.email });
  return Response.json({ id: report.id }, { status: 201 });
}
