import { z } from "zod";
import { requireWorkspace } from "@/lib/auth/access";
import { parseConversionsCsv, recordConversion } from "@/lib/tracking";

const schema = z.object({ csv: z.string().max(500_000) });

/** A list pasted from a spreadsheet ("code,type,value"): each row is one sign-up, booking… */
export async function POST(request: Request) {
  const ws = await requireWorkspace(request);
  if (ws instanceof Response) return ws;
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  let added = 0;
  let unknown = 0;
  let duplicate = 0;
  for (const row of parseConversionsCsv(parsed.data.csv).slice(0, 5000)) {
    const r = await recordConversion({ workspaceId: ws.workspace.id, ...row });
    if (r === "ok") added++;
    else if (r === "unknown") unknown++;
    else duplicate++;
  }
  return Response.json({ added, unknown, duplicate });
}
