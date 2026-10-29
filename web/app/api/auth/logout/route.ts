import { destroySession, readCookie, SESSION_COOKIE, sessionCookie } from "@/lib/auth";

export async function POST(request: Request) {
  const raw = readCookie(request, SESSION_COOKIE);
  if (raw) await destroySession(raw);
  return Response.json({ ok: true }, { headers: { "Set-Cookie": sessionCookie(null) } });
}
