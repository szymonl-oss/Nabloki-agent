import { z } from "zod";
import { authenticate, createSession, normalizeEmail, sessionCookie, toPublic, tooManyAttempts } from "@/lib/auth";
import { clientIp } from "@/lib/guard";

const schema = z.object({ email: z.string().max(254), password: z.string().max(200) });

export async function POST(request: Request) {
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const key = `login:${clientIp(request)}:${normalizeEmail(parsed.data.email)}`;
  if (tooManyAttempts(key, 10)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) return Response.json({ error: "invalid_credentials" }, { status: 401 });
  const raw = await createSession(user);
  return Response.json({ user: toPublic(user) }, { headers: { "Set-Cookie": sessionCookie(raw) } });
}
