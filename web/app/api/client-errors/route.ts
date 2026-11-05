import { z } from "zod";
import { clientIp, rateLimit } from "@/lib/guard";
import { reportError } from "@/lib/monitoring";

const schema = z.object({ message: z.string().max(500), digest: z.string().max(100).nullable(), path: z.string().max(300) });

/** Errors the browser hit on a page (error.tsx): logged and sent on like server errors. */
export async function POST(request: Request) {
  if (!(await rateLimit(`client-error:${clientIp(request)}`, 20, 3_600_000))) return Response.json({ ok: true });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  reportError(new Error(parsed.data.message || "client error"), { where: `page ${parsed.data.path}`, digest: parsed.data.digest ?? "" });
  return Response.json({ ok: true });
}
