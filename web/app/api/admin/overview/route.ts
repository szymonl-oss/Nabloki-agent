import { requireUser } from "@/lib/auth/access";
import { ownerOverview } from "@/lib/admin";

/** Platform admin: the whole business on one page (money, companies, quality, health, abuse). */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json(await ownerOverview(), { headers: { "Cache-Control": "no-store" } });
}
