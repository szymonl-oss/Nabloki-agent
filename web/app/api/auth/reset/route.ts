import { z } from "zod";
import { AuthError, resetPassword } from "@/lib/auth";

const schema = z.object({ token: z.string().min(10).max(200), password: z.string().max(200) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  try {
    await resetPassword(parsed.data.token, parsed.data.password);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
