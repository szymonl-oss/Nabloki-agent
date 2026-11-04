import { requireWorkspace } from "@/lib/auth/access";
import { accessForWorkspace } from "@/lib/billing";
import { reportError } from "@/lib/monitoring";
import { sendWeeklyReports, weeklyDue } from "@/lib/reports/weekly";

/** Which clients have a weekly report ready (agencies). */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.workspace.kind === "brand") return Response.json({ due: [], canSend: false });
  return Response.json(await weeklyDue(ws.workspace.id), { headers: { "Cache-Control": "no-store" } });
}

/** A person clicks "Send": every ready report goes to its client. */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  if (ws.workspace.kind === "brand") return Response.json({ error: "not_an_agency" }, { status: 400 });
  if ((await accessForWorkspace(ws.workspace.id)).readOnly) return Response.json({ error: "read_only" }, { status: 402 });
  const locale = new URL(request.url).searchParams.get("locale") === "en" ? "en" : "pl";
  try {
    return Response.json({ sent: await sendWeeklyReports(ws.workspace, ws.user, locale) });
  } catch (err) {
    reportError(err, { where: "weekly reports" });
    return Response.json({ error: "send_failed" }, { status: 502 });
  }
}
