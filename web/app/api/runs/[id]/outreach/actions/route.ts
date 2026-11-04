import { after } from "next/server";
import { z } from "zod";
import { listUsers } from "@/lib/auth";
import { requireRun } from "@/lib/auth/access";
import { ActionError, applyAction, dealsTouched, rememberForUndo } from "@/lib/outreach/actions";
import { clientApprovalRequired } from "@/lib/production/clientReview";
import { tick } from "@/lib/outreach/runner";
import { prepareRound } from "@/lib/agent/pipeline";
import { outreachSettingsSchema } from "@/lib/outreach/schemas";

const id = z.string().min(1).max(64);
const UNDOABLE = new Set(["approve", "cancel", "send_now", "resolve", "approve_contract", "mark_shipped", "ship_label", "approve_content", "request_changes", "clear_task", "mark_paid", "stop_deal"]);
const schema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), messageId: id }),
  z.object({ action: z.literal("cancel"), messageId: id }),
  z.object({ action: z.literal("send_now"), messageId: id }),
  z.object({ action: z.literal("edit"), messageId: id, subject: z.string().max(300), body: z.string().min(1).max(10000) }),
  z.object({
    action: z.literal("resolve"),
    dealId: id,
    decision: z.enum(["send", "close"]),
    body: z.string().max(10000).optional(),
    agreed: z.boolean().optional(),
    remember: z.boolean().optional(),
    draft: z.string().max(10000).optional(),
  }),
  z.object({ action: z.literal("stop_deal"), dealId: id }),
  z.object({ action: z.literal("pause") }),
  z.object({ action: z.literal("resume") }),
  z.object({ action: z.literal("settings"), settings: outreachSettingsSchema }),
  z.object({ action: z.literal("approve_contract"), dealId: id, text: z.string().max(20000).optional() }),
  z.object({ action: z.literal("mark_shipped"), dealId: id }),
  z.object({ action: z.literal("ship_label"), dealId: id }),
  z.object({ action: z.literal("approve_content"), dealId: id, feedback: z.string().max(5000).optional() }),
  z.object({ action: z.literal("request_changes"), dealId: id, feedback: z.string().min(1).max(5000) }),
  z.object({ action: z.literal("clear_task"), dealId: id }),
  z.object({ action: z.literal("mark_paid"), dealId: id }),
  z.object({ action: z.literal("assign"), dealId: id, assignee: z.email().max(254).nullable() }),
  z.object({ action: z.literal("note"), dealId: id, text: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal("accept_replacement"), forDealId: id }),
  z.object({ action: z.literal("reject_replacement"), forDealId: id }),
  z.object({ action: z.literal("find_more"), campaignId: id }),
  z.object({ action: z.literal("dismiss_more"), campaignId: id }),
  z.object({ action: z.literal("ack_next_steps"), seen: z.number().int().min(0).max(10000) }),
  z.object({ action: z.literal("repeat_best"), seen: z.number().int().min(0).max(10000) }),
  z.object({ action: z.literal("dismiss_proposal"), key: z.string().min(1).max(120) }),
]);

export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/outreach/actions">) {
  const { id: runId } = await params;
  const access = await requireRun(request, runId);
  if (access instanceof Response) return access;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "invalid_json" }, { status: 400 });
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  try {
    // An assignee must be someone from this agency.
    if (parsed.data.action === "assign" && parsed.data.assignee) {
      const members = (await listUsers()).filter((u) => u.workspaceId === access.run.workspaceId).map((u) => u.email);
      if (!members.includes(parsed.data.assignee)) return Response.json({ error: "not_a_member" }, { status: 400 });
    }
    const clientApproval = parsed.data.action === "approve_content" && (await clientApprovalRequired(access.run));
    // Decisions can be undone for a few seconds: remember the collaboration as it was.
    const undo = UNDOABLE.has(parsed.data.action) ? await rememberForUndo(access.run, dealsTouched(access.run, parsed.data), access.user.email) : null;
    const run = await applyAction(runId, parsed.data, access.user.email, { clientApproval });
    // Approvals and "send now" should go out without waiting for the next timer.
    after(() => tick(runId));
    // "Find more creators": a new round for that campaign, like the chat's add_creators.
    if (parsed.data.action === "find_more") {
      const campaignId = parsed.data.campaignId;
      after(async () => {
        try {
          const work = await prepareRound(runId, { mode: "add_creators", campaignId, count: 5, criteria: "" });
          await work();
        } catch (err) {
          console.error("find_more round failed", err);
        }
      });
    }
    return Response.json(run, undo ? { headers: { "X-Undo-Token": undo } } : undefined);
  } catch (err) {
    if (err instanceof ActionError) return Response.json({ error: err.message }, { status: 409 });
    if (err instanceof Error && err.message.includes("not found")) return Response.json({ error: "not_found" }, { status: 404 });
    throw err;
  }
}
