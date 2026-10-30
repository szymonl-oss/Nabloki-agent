import { z } from "zod";
import { checkRateLimit, clientIp } from "@/lib/guard";
import { resolveShare } from "@/lib/share";
import { recordClientFeedback } from "@/lib/share/feedback";
import { shareView } from "@/lib/share/view";
import { getWorkspace } from "@/lib/workspace";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };
const PER_DAY = 300;

const schema = z.object({
  kind: z.enum(["campaign", "creator"]),
  id: z.string().min(1).max(64),
  vote: z.enum(["up", "down"]).nullable(),
  comment: z.string().trim().max(1000).nullable().default(null),
});

/** Public: the client's 👍/👎 and comment on one campaign or creator. */
export async function POST(request: Request, { params }: RouteContext<"/api/share/[token]/feedback">) {
  const { token } = await params;
  const share = await resolveShare(token);
  if (!share) return Response.json({ error: "not_found" }, { status: 404, headers });
  // Per link and address, so one page can't flood the agency's run.
  const key = new Request(request.url, { headers: { "x-real-ip": `share:${share.id}:${clientIp(request)}` } });
  if (!checkRateLimit(key, PER_DAY)) return Response.json({ error: "rate_limited" }, { status: 429, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400, headers });

  const run = await recordClientFeedback(share, parsed.data);
  if (!run) return Response.json({ error: "not_found" }, { status: 404, headers });
  return Response.json(shareView(run, share, await getWorkspace(share.workspaceId)), { headers });
}
