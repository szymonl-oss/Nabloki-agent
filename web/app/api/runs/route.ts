import { after } from "next/server";
import { budgetState } from "@/lib/agent/usage";
import { z } from "zod";
import { contentLocale } from "@/lib/locale";
import { kickoffQuestions } from "@/lib/kickoff";
import { createNewRun, fillGaps, isDemoMode } from "@/lib/agent/pipeline";
import { requireClient, requireWorkspace } from "@/lib/auth/access";
import { accessForWorkspace, BRAND_TRIAL } from "@/lib/billing";
import { isPublicUrl, normalizeInputUrl, rateLimit } from "@/lib/guard";
import { chatMessage } from "@/lib/chat/handle";
import { listRunsByWorkspace, updateRun } from "@/lib/store";
import { runSummary } from "@/lib/summary";
import { clientForUrl, listClients, workspaceKind, type Client } from "@/lib/workspace";

export const maxDuration = 300;

const schema = z.object({
  clientId: z.string().max(64).optional(),
  url: z.string().trim().min(3).max(500).transform(normalizeInputUrl).refine(isPublicUrl, "invalid_url").optional(),
  brief: z.string().trim().max(4000).default(""),
  locale: contentLocale(),
  /** The interface language as sent (e.g. "de"): the plan is written in it. */
  ui: z.enum(["pl", "en"]).optional(),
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
  const { clientId, url, brief, locale, fromPrompt, ui } = parsed.data;

  const access = clientId ? await requireClient(request, clientId) : await requireWorkspace(request);
  if (access instanceof Response) return access;
  const { user, workspace } = access;
  // A brand's campaigns all belong to the brand itself (its one client).
  const own = workspaceKind(workspace) === "brand" && !("client" in access) ? (await listClients(workspace.id))[0] : undefined;
  const client: Client = "client" in access ? (access.client as Client) : (own ?? (await clientForUrl(workspace.id, url!)));

  const plan = await accessForWorkspace(workspace.id);
  if (plan.readOnly) return Response.json({ error: plan.reason === "unverified" ? "unverified" : "read_only" }, { status: 402 });
  if (plan.reason === "trial" && workspaceKind(workspace) === "brand" && (await listRunsByWorkspace(workspace.id)).length >= BRAND_TRIAL.campaigns) {
    return Response.json({ error: "trial_limit", limit: BRAND_TRIAL.campaigns }, { status: 403 });
  }

  // The company's monthly AI limit: a new campaign's research waits once it's used up.
  if (!isDemoMode() && (await budgetState(workspace)).over) return Response.json({ error: "ai_budget" }, { status: 402 });
  // Daily limit per account (real analyses cost API credits).
  if (!isDemoMode() && user.role !== "admin" && !(await rateLimit(`user:${user.id}`, Number(process.env.RUNS_PER_DAY ?? 20)))) {
    return Response.json({ error: "rate_limited" }, { status: 429 });
  }

  const fullBrief = [client.brief, brief].filter(Boolean).join("\n\n");
  const run = await createNewRun({ url: own ? client.url : (url ?? client.url), brief: fullBrief, locale, ownerId: user.id, workspaceId: workspace.id, clientId: client.id, writeIn: ui });
  if (fromPrompt && brief) {
    // Only what the brief doesn't say yet, as answers to click; the plan keeps building meanwhile.
    const currency = client.settings?.currency ?? (locale === "pl" ? "PLN" : "EUR");
    const questions = kickoffQuestions(fullBrief, currency, locale);
    const pl = locale === "pl";
    const ask = questions.length
      ? pl
        ? ` Zanim skończę, ${questions.length === 1 ? "jedno szybkie pytanie" : `${questions.length} szybkie pytania`}. Kliknij odpowiedź albo pomiń, wtedy ustawię to sam.`
        : ` Before I finish, ${questions.length === 1 ? "one quick question" : `${questions.length} quick questions`}. Click an answer or skip it and I'll decide.`
      : "";
    const ack = pl
      ? `Zaczynam: analizuję ${client.name}, potem zaproponuję kampanie i dobiorę twórców. Plan pojawia się na bieżąco w „Podglądzie”.${ask}`
      : `On it: analysing ${client.name}, then I'll propose campaigns and find creators. The plan fills in under “Preview” as I go.${ask}`;
    await updateRun(run.id, (r) => {
      r.chat = [chatMessage("user", brief), chatMessage("agent", ack, questions)];
    });
  }
  after(() => fillGaps(run.id));
  return Response.json({ id: run.id, clientId: client.id, demo: run.demo }, { status: 201 });
}
