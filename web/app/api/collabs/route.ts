import { listUsers } from "@/lib/auth";
import { requireWorkspace } from "@/lib/auth/access";
import { listCollaborations } from "@/lib/collabs";

/** All collaborations of the agency, across clients and campaigns, plus the team for assigning. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [collabs, users] = await Promise.all([listCollaborations(ws.workspace.id), listUsers()]);
  const members = users.filter((u) => u.workspaceId === ws.workspace.id).map((u) => ({ email: u.email, name: u.name }));
  return Response.json({ collabs, members, me: ws.user.email }, { headers: { "Cache-Control": "no-store" } });
}
