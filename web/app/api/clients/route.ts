import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { isPublicUrl, normalizeInputUrl } from "@/lib/guard";
import { listRunsByWorkspace } from "@/lib/store";
import { runSummary } from "@/lib/summary";
import { accessForWorkspace } from "@/lib/billing";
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

// A link to the site, a social profile or a marketplace shop; a business without any link
// describes itself in the brief instead.
const schema = z
  .object({
    name: z.string().trim().min(1).max(120),
    url: z.union([z.literal(""), z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url")]).default(""),
    brief: z.string().trim().max(4000).default(""),
  })
  .refine((v) => v.url || v.brief.length >= 20, "url_or_description");

export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    // The exact problem, so the form can say what to fix.
    const name = typeof body?.name === "string" ? body.name.trim() : "";
    const url = typeof body?.url === "string" ? body.url.trim() : "";
    const brief = typeof body?.brief === "string" ? body.brief.trim() : "";
    const error = !name ? "name_required" : name.length > 120 ? "name_too_long" : url && !isPublicUrl(normalizeInputUrl(url)) ? "invalid_url" : brief.length > 4000 ? "brief_too_long" : "url_or_description";
    return Response.json({ error }, { status: 400 });
  }
  const access = await accessForWorkspace(ws.workspace.id);
  if (access.readOnly) return Response.json({ error: access.reason === "unverified" ? "unverified" : "read_only" }, { status: 402 });
  if ((await listClients(ws.workspace.id)).length >= access.clientLimit) {
    return Response.json({ error: "plan_limit", limit: access.clientLimit }, { status: 403 });
  }
  const client = await createClient({ workspaceId: ws.workspace.id, ...parsed.data });
  return Response.json({ client }, { status: 201 });
}
