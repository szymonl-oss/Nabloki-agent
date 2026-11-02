import { z } from "zod";
import { requireUser } from "@/lib/auth/access";
import { listUsers } from "@/lib/auth";
import { kvList } from "@/lib/kv";
import { listRunsByWorkspace } from "@/lib/store";
import { updateWorkspace, workspaceKind, type Workspace } from "@/lib/workspace";

/** Platform admin: every account, newest first, to spot abuse of open sign-up. */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  const [workspaces, users] = await Promise.all([kvList<Workspace>("workspaces"), listUsers()]);
  const rows = await Promise.all(
    workspaces.map(async (ws) => {
      const owner = users.find((u) => u.workspaceId === ws.id && u.workspaceRole === "owner");
      const runs = await listRunsByWorkspace(ws.id);
      return {
        id: ws.id,
        name: ws.name,
        kind: workspaceKind(ws),
        createdAt: ws.createdAt,
        owner: owner?.email ?? null,
        verified: !ws.unverified,
        suspendedAt: ws.suspendedAt ?? null,
        campaigns: runs.length,
        sent: runs.reduce((n, r) => n + (r.outreach?.sentLog.length ?? 0), 0),
      };
    }),
  );
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json({ workspaces: rows }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({ id: z.string().min(1).max(64), suspended: z.boolean() });

/** Suspends an account (read-only, nothing goes out) or lifts the suspension. */
export async function PATCH(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const ws = await updateWorkspace(parsed.data.id, { suspendedAt: parsed.data.suspended ? new Date().toISOString() : null });
  if (!ws) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json({ id: ws.id, suspendedAt: ws.suspendedAt ?? null });
}
