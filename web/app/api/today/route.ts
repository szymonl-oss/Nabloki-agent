import { requireWorkspace } from "@/lib/auth/access";
import { budgetState } from "@/lib/agent/usage";
import { isDemoMode } from "@/lib/agent/pipeline";
import { listRunsByWorkspace } from "@/lib/store";
import { today } from "@/lib/today";
import { listClients } from "@/lib/workspace";

/** The "Today" screen of an account: what waits, what the agent did, where the campaigns are. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [runs, clients] = await Promise.all([listRunsByWorkspace(ws.workspace.id), listClients(ws.workspace.id)]);
  const locale = new URL(request.url).searchParams.get("locale") === "en" ? "en" : "pl";
  const ownPage = ws.workspace.kind === "brand" && clients[0] ? `/app/c/${clients[0].id}` : null;
  const ai = await budgetState(ws.workspace);
  return Response.json(
    { ...today(runs, new Map(clients.map((c) => [c.id, c.name])), locale, Date.now(), { demo: isDemoMode(), ownPage, workspace: ws.workspace }), ai: ai.warn ? { share: ai.share, over: ai.over } : null },
    { headers: { "Cache-Control": "no-store" } },
  );
}
