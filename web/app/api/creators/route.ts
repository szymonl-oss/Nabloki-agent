import { requireWorkspace } from "@/lib/auth/access";
import { buildRoster } from "@/lib/creators";

/** The agency's creator database. Contact emails stay out of the list view. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const creators = (await buildRoster(ws.workspace.id)).map(({ email: _email, appearances, ...rest }) => ({
    ...rest,
    hasEmail: Boolean(_email),
    campaigns: appearances.length,
    deals: appearances.filter((a) => a.dealId).length,
  }));
  return Response.json({ creators }, { headers: { "Cache-Control": "no-store" } });
}
