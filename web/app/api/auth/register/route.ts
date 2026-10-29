import { z } from "zod";
import { AuthError, createSession, register, sessionCookie, toPublic, tooManyAttempts } from "@/lib/auth";
import { clientIp } from "@/lib/guard";

const schema = z.object({
  email: z.email().max(254),
  password: z.string().max(200),
  name: z.string().trim().min(1).max(120),
  invite: z.string().trim().max(64).nullable().default(null),
});

export async function POST(request: Request) {
  if (tooManyAttempts(`register:${clientIp(request)}`, 10)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  try {
    const user = await register(parsed.data);
    const raw = await createSession(user);
    return Response.json({ user: toPublic(user) }, { status: 201, headers: { "Set-Cookie": sessionCookie(raw) } });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
