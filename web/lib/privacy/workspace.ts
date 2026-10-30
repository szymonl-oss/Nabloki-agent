// Deleting an agency removes everything it owns: campaigns, clients, links,
// connections, notes, invitations and its people's accounts.
import { listInvites, listUsers } from "../auth";
import { listCreatorRecords } from "../creators";
import { deleteConnection, listConnections } from "../integrations";
import { kvDelete, kvGet, kvList } from "../kv";
import { listSharesByWorkspace } from "../share";
import { deleteRun, listRunsByWorkspace } from "../store";
import { listClients } from "../workspace";

export async function deleteWorkspaceData(workspaceId: string) {
  const runs = await listRunsByWorkspace(workspaceId);
  for (const r of runs) {
    for (const d of r.outreach?.deals ?? []) {
      await kvDelete("creatorPortals", d.id);
      await kvDelete("portalFiles", `${d.id}:invoice`);
    }
    await deleteRun(r.id);
  }
  for (const c of await listClients(workspaceId)) await kvDelete("clients", c.id);
  for (const s of await listSharesByWorkspace(workspaceId)) await kvDelete("shares", s.id);
  for (const c of await listConnections(workspaceId)) await deleteConnection(c.id);
  for (const r of await listCreatorRecords(workspaceId)) await kvDelete("creatorNotes", `${workspaceId}:${r.key}`);
  for (const e of (await kvList<{ workspaceId: string; hash: string }>("erasures")).filter((x) => x.workspaceId === workspaceId)) await kvDelete("erasures", `${workspaceId}:${e.hash}`);
  for (const i of (await listInvites()).filter((x) => x.workspaceId === workspaceId)) await kvDelete("invites", i.code);
  const people = (await listUsers()).filter((u) => u.workspaceId === workspaceId);
  for (const u of people) {
    const feed = await kvGet<{ hash: string }>("calendarFeedByUser", u.email);
    if (feed) await kvDelete("calendarFeeds", feed.hash);
    await kvDelete("calendarFeedByUser", u.email);
    // Without the account, its sessions no longer resolve to anyone.
    await kvDelete("users", u.email);
  }
  for (const u of (await kvList<{ workspaceId?: string; month?: string }>("apidirectUsage")).filter((x) => x.workspaceId === workspaceId)) await kvDelete("apidirectUsage", `${workspaceId}:${u.month}`);
  await kvDelete("workspaces", workspaceId);
  return { campaigns: runs.length, people: people.length };
}
