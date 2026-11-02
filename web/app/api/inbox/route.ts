import { requireWorkspace } from "@/lib/auth/access";
import { attentionItems } from "@/lib/notify";
import { listRunsByWorkspace } from "@/lib/store";
import { listClients } from "@/lib/workspace";

/** Everything waiting for a person across the agency's campaigns, newest campaign first. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [runs, clients] = await Promise.all([listRunsByWorkspace(ws.workspace.id), listClients(ws.workspace.id)]);
  const items = runs.flatMap((run) => {
    const campaign = run.campaigns.find((c) => !c.archived)?.name ?? null;
    const client = clients.find((c) => c.id === run.clientId)?.name ?? null;
    const list = attentionItems(run).map((item) => ({ ...item, key: `${run.id}:${item.key}`, runId: run.id, brand: run.brand?.name ?? run.input.url, campaign, client }));
    // The agent asked questions about the plan: also the person's call.
    if (run.status === "questions") list.unshift({ key: `${run.id}:questions`, text: "", runId: run.id, brand: run.brand?.name ?? run.input.url, campaign, client, questions: true } as (typeof list)[number] & { questions: true });
    return list;
  });
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
