import { after } from "next/server";
import { z } from "zod";
import { requireRun } from "@/lib/auth/access";
import { chatMessage, handleChat } from "@/lib/chat/handle";
import { updateRun } from "@/lib/store";

export const maxDuration = 300;
const schema = z.object({ text: z.string().trim().min(1).max(2000) });

export async function POST(request: Request, { params }: RouteContext<"/api/runs/[id]/chat">) {
  const { id } = await params;
  const access = await requireRun(request, id);
  if (access instanceof Response) return access;
  if (access.run.chatBusy) return Response.json({ error: "busy" }, { status: 409 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });

  const run = await updateRun(id, (r) => {
    r.chat = [...(r.chat ?? []), chatMessage("user", parsed.data.text)];
    r.chatBusy = true;
    r.chatActivity = [];
  });
  after(() => handleChat(id, new URL(request.url).origin));
  return Response.json(run, { status: 202 });
}
