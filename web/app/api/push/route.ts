import { requireUser } from "@/lib/auth/access";
import { pushEnabled, pushPublicKey } from "@/lib/push";

/** Whether phone notifications are set up here, and the public key the browser subscribes with. */
export async function GET(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  return Response.json({ enabled: pushEnabled(), publicKey: pushPublicKey() }, { headers: { "Cache-Control": "no-store" } });
}
