import { z } from "zod";
import { budgetState, usageFor } from "@/lib/agent/usage";
import { listProblems, pilotNumbers } from "@/lib/pilot";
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
  const [workspaces, users, problems] = await Promise.all([kvList<Workspace>("workspaces"), listUsers(), listProblems()]);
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
        // The pilot at a glance: how creators answered, how much deciding took, what the AI cost.
        pilot: pilotNumbers(runs),
        ai: { ...(await budgetState(ws)), month: (await usageFor(ws.id)).byTask },
        problems: problems.filter((p) => p.workspaceId === ws.id).length,
      };
    }),
  );
  rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return Response.json({ workspaces: rows }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({ id: z.string().min(1).max(64), suspended: z.boolean().optional(), aiBudgetUsd: z.number().min(0).max(100_000).nullable().optional() });

/** Suspends an account (read-only, nothing goes out) or lifts the suspension. */
export async function PATCH(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const { suspended, aiBudgetUsd } = parsed.data;
  const ws = await updateWorkspace(parsed.data.id, {
    ...(suspended !== undefined ? { suspendedAt: suspended ? new Date().toISOString() : null } : {}),
    ...(aiBudgetUsd !== undefined ? { aiBudgetUsd } : {}),
  });
  if (!ws) return Response.json({ error: "not_found" }, { status: 404 });
  return Response.json({ id: ws.id, suspendedAt: ws.suspendedAt ?? null, aiBudgetUsd: ws.aiBudgetUsd ?? null });
}
