import { after } from "next/server";
import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { answerChoice, ChoiceError } from "@/lib/chat/answer";
import { handleChat } from "@/lib/chat/handle";

export const maxDuration = 300;
const schema = z.object({
  messageId: z.string().min(1).max(64),
  cardId: z.string().min(1).max(64),
  options: z.array(z.string().max(64)).max(12).default([]),
  other: z.string().max(500).nullable().optional(),
  skip: z.boolean().optional(),
});

/** An answer clicked on a question card in the chat. */
export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/answer">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  try {
    const { run, work, chat } = await answerChoice(id, parsed.data);
    if (work) after(work);
    if (chat) after(() => handleChat(id, new URL(request.url).origin));
    return Response.json(run);
  } catch (err) {
    if (err instanceof ChoiceError) return Response.json({ error: err.message }, { status: err.message === "not_found" ? 404 : 409 });
    throw err;
  }
}
