// One-time move of pre-agency accounts: a workspace for the person, and a client
// (by website) for each of their existing campaigns. Safe to run again.
import type { User } from "../auth";
import { saveUser } from "../auth";
import { listRunsByOwner, updateRun } from "../store";
import { clientForUrl, createWorkspace } from "./index";

export async function migrateUser(user: User): Promise<User> {
  if (user.workspaceId) return user;
  const ws = await createWorkspace(`${user.name}: agencja`);
  const next: User = { ...user, workspaceId: ws.id, workspaceRole: "owner" };
  await saveUser(next);
  for (const run of await listRunsByOwner(user.id)) {
    if (run.workspaceId) continue;
    const client = await clientForUrl(ws.id, run.input.url, run.brand?.name);
    await updateRun(run.id, (r) => {
      r.workspaceId = ws.id;
      r.clientId = client.id;
    });
  }
  return next;
}
