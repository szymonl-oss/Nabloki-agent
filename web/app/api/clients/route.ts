import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { isPublicUrl, normalizeInputUrl } from "@/lib/guard";
import { listRunsByWorkspace } from "@/lib/store";
import { runSummary } from "@/lib/summary";
import { createClient, listClients } from "@/lib/workspace";

/** Clients with a short status each, for the sidebar and the dashboard. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [clients, runs] = await Promise.all([listClients(ws.workspace.id), listRunsByWorkspace(ws.workspace.id)]);
  return Response.json(
    {
      clients: clients.map((c) => {
        const mine = runs.filter((r) => r.clientId === c.id).map(runSummary);
        return {
          ...c,
          campaigns: mine.length,
          working: mine.some((r) => r.working),
          needsYou: mine.reduce((a, r) => a + r.needsYou, 0),
          lastRun: mine[0] ?? null,
        };
      }),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}

const schema = z.object({
  name: z.string().trim().min(1).max(120),
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url"),
  brief: z.string().trim().max(4000).default(""),
});

export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const client = await createClient({ workspaceId: ws.workspace.id, ...parsed.data });
  return Response.json({ client }, { status: 201 });
}
