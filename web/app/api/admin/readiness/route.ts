import { requireUser } from "@/lib/auth/access";
import { readiness } from "@/lib/pilot";

/** Platform admin: what's connected for a real pilot (only whether a setting is present, never its value). */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json({ items: readiness() }, { headers: { "Cache-Control": "no-store" } });
}
