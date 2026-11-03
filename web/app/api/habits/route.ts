import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { habitsFor, recordChoice, resetHabit, usualChoice } from "@/lib/decisions/habits";

/** The account's decision habits: shown in the settings and used for the recommended button. */
export async function GET(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const habits = await habitsFor(ws.workspace.id);
  return Response.json({ habits, usual: Object.fromEntries(Object.entries(habits).map(([k, h]) => [k, usualChoice(h)])) }, { headers: { "Cache-Control": "no-store" } });
}

const schema = z.object({ key: z.string().min(1).max(80), label: z.string().max(120), option: z.string().min(1).max(40), optionLabel: z.string().max(120) });

/** Records which option the person chose for a kind of decision. */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  await recordChoice(ws.workspace.id, parsed.data.key, parsed.data.label, parsed.data.option, parsed.data.optionLabel);
  return Response.json({ ok: true });
}

/** Resets one habit (?key=) or all of them. */
export async function DELETE(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  await resetHabit(ws.workspace.id, new URL(request.url).searchParams.get("key"));
  return Response.json({ ok: true });
}
