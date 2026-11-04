import { z } from "zod";
import { requireUser } from "@/lib/auth/access";
import { pushEnabled, removePushSubscription, savePushSubscription } from "@/lib/push";

const subscription = z.object({
  endpoint: z.url().startsWith("https://").max(1000),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
});

/** This phone or browser gets decisions as notifications. */
export async function POST(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  if (!pushEnabled()) return Response.json({ error: "push_not_configured" }, { status: 409 });
  const parsed = subscription.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  if (!user.workspaceId) return Response.json({ error: "no_workspace" }, { status: 404 });
  await savePushSubscription(user, parsed.data);
  return Response.json({ ok: true }, { status: 201 });
}

/** Stops notifications on this device. */
export async function DELETE(request: Request) {
  const user = await requireUser(request);
  if (user instanceof Response) return user;
  const parsed = z.object({ endpoint: z.url().max(1000) }).safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "invalid_input" }, { status: 400 });
  await removePushSubscription(parsed.data.endpoint);
  return Response.json({ ok: true });
}
