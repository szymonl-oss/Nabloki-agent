import { requireWorkspace } from "@/lib/auth/access";
import { computeBenchmarks, samplesOf } from "@/lib/benchmarks";
import { decisionsFor } from "@/lib/decisions";
import { habitsFor } from "@/lib/decisions/habits";
import { clientApprovalRequired } from "@/lib/production/clientReview";
import { listRunsByWorkspace } from "@/lib/store";
import { listClients } from "@/lib/workspace";

/** Every decision waiting for a person across the account's campaigns, most urgent first. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const [runs, clients, habits] = await Promise.all([listRunsByWorkspace(ws.workspace.id), listClients(ws.workspace.id), habitsFor(ws.workspace.id)]);
  const samples = samplesOf(runs);
  const benchmarks = new Map<string, ReturnType<typeof computeBenchmarks>>();
  const items = [];
  for (const run of runs) {
    const currency = run.outreach?.settings.currency ?? "PLN";
    if (!benchmarks.has(currency)) benchmarks.set(currency, computeBenchmarks(samples, currency, null));
    const decisions = decisionsFor(run, { locale: run.locale, benchmarks: benchmarks.get(currency), clientApproval: await clientApprovalRequired(run), habits });
    if (!decisions.length) continue;
    const campaign = run.campaigns.find((c) => !c.archived)?.name ?? null;
    const client = clients.find((c) => c.id === run.clientId)?.name ?? null;
    const brand = run.brand?.name ?? run.input.url;
    for (const d of decisions) items.push({ ...d, key: `${run.id}:${d.key}`, brand, campaign, client });
  }
  // Across campaigns too: what blocks a creator first, then the oldest.
  items.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.since.localeCompare(b.since));
  return Response.json({ items }, { headers: { "Cache-Control": "no-store" } });
}
