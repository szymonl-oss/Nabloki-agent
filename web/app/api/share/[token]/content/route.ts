import { z } from "zod";
import { checkRateLimit, clientIp } from "@/lib/guard";
import { notify } from "@/lib/notify";
import { ClientReviewError, clientDecision } from "@/lib/production/clientReview";
import { resolveShare } from "@/lib/share";
import { shareView } from "@/lib/share/view";
import { getWorkspace } from "@/lib/workspace";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" };

const schema = z
  .object({
    dealId: z.string().min(1).max(64),
    decision: z.enum(["approve", "changes"]),
    comment: z.string().trim().max(2000).nullable().default(null),
  })
  .refine((v) => v.decision === "approve" || Boolean(v.comment), "changes need a comment");

/** Public: the client approves a creator's draft or asks for changes. */
export async function POST(request: Request, { params }: RouteContext<"/api/share/[token]/content">) {
  const { token } = await params;
  const share = await resolveShare(token);
  if (!share) return Response.json({ error: "not_found" }, { status: 404, headers });
  const key = new Request(request.url, { headers: { "x-real-ip": `share-content:${share.id}:${clientIp(request)}` } });
  if (!checkRateLimit(key, 100)) return Response.json({ error: "rate_limited" }, { status: 429, headers });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400, headers });

  try {
    const run = await clientDecision(share.runId, parsed.data.dealId, parsed.data.decision, parsed.data.comment);
    const deal = run.outreach!.deals.find((d) => d.id === parsed.data.dealId)!;
    const pl = run.locale === "pl";
    const text =
      parsed.data.decision === "approve"
        ? pl ? `${deal.creatorName}: klient zaakceptował treść` : `${deal.creatorName}: the client approved the content`
        : pl ? `${deal.creatorName}: klient prosi o poprawki (wiadomość czeka na Twoją akceptację)` : `${deal.creatorName}: the client asked for changes (message awaiting your approval)`;
    await notify(run, [{ key: `client-content:${deal.id}:${Date.now()}`, text }], `/app/${run.id}?tab=deals&deal=${deal.id}`).catch(() => {});
    return Response.json(shareView(run, share, await getWorkspace(share.workspaceId)), { headers });
  } catch (err) {
    if (err instanceof ClientReviewError) return Response.json({ error: err.message }, { status: 409, headers });
    throw err;
  }
}
