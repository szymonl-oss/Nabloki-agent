import { currentUser, toPublic } from "@/lib/auth";

export async function GET(request: Request) {
  const user = await currentUser(request);
  return Response.json({ user: user ? toPublic(user) : null }, { headers: { "Cache-Control": "no-store" } });
}
