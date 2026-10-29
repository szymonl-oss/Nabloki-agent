import type { Run } from "../agent/schemas";
import { getRun } from "../store";
import { getClient, getWorkspace, type Client, type Workspace } from "../workspace";
import { currentUser, type User } from "./index";

const deny = (status: number, error: string) => Response.json({ error }, { status });

export async function requireUser(request: Request): Promise<User | Response> {
  return (await currentUser(request)) ?? deny(401, "unauthorized");
}

/** Whether a person may see a run: anyone in its agency (admins see all). */
export function canAccessRun(user: User, run: Run) {
  if (user.role === "admin") return true;
  if (run.workspaceId) return run.workspaceId === user.workspaceId;
  return run.ownerId === user.id;
}

/** The run, if the signed-in person's agency owns it. 404 otherwise, to not leak ids. */
export async function requireRun(request: Request, id: string): Promise<{ user: User; run: Run } | Response> {
  const user = await currentUser(request);
  if (!user) return deny(401, "unauthorized");
  const run = await getRun(id);
  if (!run || !canAccessRun(user, run)) return deny(404, "not_found");
  return { user, run };
}

export async function requireWorkspace(request: Request): Promise<{ user: User; workspace: Workspace } | Response> {
  const user = await currentUser(request);
  if (!user) return deny(401, "unauthorized");
  const workspace = user.workspaceId ? await getWorkspace(user.workspaceId) : null;
  if (!workspace) return deny(404, "no_workspace");
  return { user, workspace };
}

export async function requireClient(request: Request, clientId: string): Promise<{ user: User; workspace: Workspace; client: Client } | Response> {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const client = await getClient(clientId);
  if (!client || client.workspaceId !== ws.workspace.id) return deny(404, "not_found");
  return { ...ws, client };
}
