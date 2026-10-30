import { after } from "next/server";
import { z } from "zod";
import { createNewRun, fillGaps, isDemoMode } from "@/lib/agent/pipeline";
import { requireClient, requireWorkspace } from "@/lib/auth/access";
import { accessForWorkspace } from "@/lib/billing";
import { isPublicUrl, normalizeInputUrl, rateLimit } from "@/lib/guard";
import { chatMessage } from "@/lib/chat/handle";
import { listRunsByWorkspace, updateRun } from "@/lib/store";
import { runSummary } from "@/lib/summary";
import { clientForUrl, type Client } from "@/lib/workspace";

export const maxDuration = 300;

const schema = z.object({
  clientId: z.string().max(64).optional(),
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url").optional(),
  brief: z.string().trim().max(4000).default(""),
  locale: z.enum(["pl", "en"]).default("pl"),
  /** The brief came from the chat prompt: start the conversation with it. */
  fromPrompt: z.boolean().default(false),
});

/** The agency's campaigns (optionally one client's), newest first. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const clientId = new URL(request.url).searchParams.get("clientId") ?? undefined;
  const runs = await listRunsByWorkspace(ws.workspace.id, clientId);
  return Response.json({ runs: runs.map(runSummary) }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || (!parsed.data.clientId && !parsed.data.url)) return Response.json({ error: "invalid_url" }, { status: 400 });
  const { clientId, url, brief, locale, fromPrompt } = parsed.data;

  const access = clientId ? await requireClient(request, clientId) : await requireWorkspace(request);
  if (access instanceof Response) return access;
  const { user, workspace } = access;
  const client: Client = "client" in access ? (access.client as Client) : await clientForUrl(workspace.id, url!);

  if ((await accessForWorkspace(workspace.id)).readOnly) return Response.json({ error: "read_only" }, { status: 402 });

  // Daily limit per account (real analyses cost API credits).
  if (!isDemoMode() && user.role !== "admin" && !(await rateLimit(`user:${user.id}`, Number(process.env.RUNS_PER_DAY ?? 20)))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  const fullBrief = [client.brief, brief].filter(Boolean).join("\n\n");
  const run = await createNewRun({ url: url ?? client.url, brief: fullBrief, locale, ownerId: user.id, workspaceId: workspace.id, clientId: client.id });
  if (fromPrompt && brief) {
    const ack =
      locale === "pl"
        ? `Zaczynam: analizuję ${client.name}, potem przygotuję kampanie i dobiorę twórców. Podgląd po prawej zmienia się na bieżąco. Możesz w każdej chwili napisać, co zmienić.`
        : `On it: analysing ${client.name}, then I'll design campaigns and find creators. The preview on the right updates live. Tell me anytime what to change.`;
    await updateRun(run.id, (r) => {
      r.chat = [chatMessage("user", brief), chatMessage("agent", ack)];
    });
  }
  after(() => fillGaps(run.id));
  return Response.json({ id: run.id, clientId: client.id, demo: run.demo }, { status: 201 });
}
