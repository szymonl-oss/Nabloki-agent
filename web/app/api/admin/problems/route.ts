import { requireUser } from "@/lib/auth/access";
import { listProblems } from "@/lib/pilot";

/** Platform admin: what people reported from decision cards, newest first. */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (user.role !== "admin") return Response.json({ error: "forbidden" }, { status: 403 });
  return Response.json({ problems: (await listProblems()).slice(0, 200) }, { headers: { "Cache-Control": "no-store" } });
}
