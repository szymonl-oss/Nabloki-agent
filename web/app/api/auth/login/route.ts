import { z } from "zod";
import { authenticate, createSession, getUser, isAdminEmail, normalizeEmail, sessionCookie, toPublic, tooManyAttempts } from "@/lib/auth";
import { storageProblem } from "@/lib/db";
import { clientIp } from "@/lib/guard";

const schema = z.object({ email: z.string().max(254), password: z.string().max(200) });

export async function POST(request: Request) {
  const problem = storageProblem();
  if (problem) return Response.json({ error: problem }, { status: 503 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  const key = `login:${clientIp(request)}:${normalizeEmail(parsed.data.email)}`;
  if (tooManyAttempts(key, 10)) return Response.json({ error: "too_many_attempts" }, { status: 429 });
  const user = await authenticate(parsed.data.email, parsed.data.password);
  if (!user) {
    // The platform admin's first account is made on the sign-up page; say so (only for that address).
    const first = isAdminEmail(parsed.data.email) && !(await getUser(parsed.data.email));
    return Response.json({ error: first ? "admin_not_registered" : "invalid_credentials" }, { status: 401 });
  }
  const raw = await createSession(user);
  return Response.json({ user: toPublic(user) }, { headers: { "Set-Cookie": sessionCookie(raw) } });
}
