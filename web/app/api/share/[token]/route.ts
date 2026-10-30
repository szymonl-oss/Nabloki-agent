import { resolveShare, updateShare } from "@/lib/share";
import { shareViewFor } from "@/lib/share/view";
import { getRun } from "@/lib/store";
import { getWorkspace } from "@/lib/workspace";

const headers = { "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" };
const VIEW_EVERY_MS = 5 * 60 * 1000;

/** Public: the campaign as the agency's client sees it. */
export async function GET(_request: Request, { params }: RouteContext<"/api/share/[token]">) {
  const { token } = await params;
  const share = await resolveShare(token);
  const run = share ? await getRun(share.runId) : null;
  if (!share || !run) return Response.json({ error: "not_found" }, { status: 404, headers });
  if (!share.lastViewedAt || Date.now() - Date.parse(share.lastViewedAt) > VIEW_EVERY_MS) {
    await updateShare(share.id, { lastViewedAt: new Date().toISOString() });
  }
  const workspace = await getWorkspace(share.workspaceId);
  return Response.json(await shareViewFor(run, share, workspace), { headers });
}
